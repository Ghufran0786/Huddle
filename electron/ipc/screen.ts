import {
  BrowserWindow,
  desktopCapturer,
  globalShortcut,
  ipcMain,
  screen,
  shell,
  systemPreferences,
} from "electron";

type WindowAccessor = () => BrowserWindow | null;

export type ScreenAccessStatus =
  | "not-determined"
  | "granted"
  | "denied"
  | "restricted"
  | "unknown";

/** macOS gates screen capture behind a TCC permission; everywhere else
 *  capture is unconditionally allowed. We treat lookup failures as
 *  `unknown` so the renderer can still attempt a capture (which will
 *  surface a real OS error if it actually fails). */
export function getScreenAccess(): ScreenAccessStatus {
  if (process.platform !== "darwin") return "granted";
  try {
    return systemPreferences.getMediaAccessStatus(
      "screen",
    ) as ScreenAccessStatus;
  } catch {
    return "unknown";
  }
}

/** Register screen-related IPC handlers + the "capture and ask" global
 *  hotkey. Channel names and payload shapes are preserved verbatim. */
export function registerScreenIpc(getWindow: WindowAccessor): void {
  // Screen Recording permission + silent snapshot capture for "Ask AI with
  // screenshot". On macOS, a single getSources() call triggers the native
  // permission dialog the first time, then subsequent calls are silent.
  ipcMain.handle("screen:get-access", () => getScreenAccess());

  ipcMain.handle("screen:open-settings", async () => {
    if (process.platform === "darwin") {
      await shell.openExternal(
        "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture",
      );
      return true;
    }
    if (process.platform === "win32") {
      await shell.openExternal("ms-settings:privacy-broadfilesystemaccess");
      return true;
    }
    return false;
  });

  ipcMain.handle("screen:trigger-prompt", async () => {
    // Calling getSources() is what causes macOS to display the permission
    // prompt the first time. We discard the result.
    try {
      await desktopCapturer.getSources({
        types: ["screen"],
        thumbnailSize: { width: 1, height: 1 },
      });
    } catch {
      // Permission denied or not available
    }
    return getScreenAccess();
  });

  ipcMain.handle("screen:capture", async () => {
    // Silent full-screen snapshot. Unlike getDisplayMedia() this is a
    // one-shot frame grab; on macOS 13+ it does not engage the continuous
    // recording indicator for longer than the single frame.
    try {
      const { width, height } = screen.getPrimaryDisplay().size;
      const scale = 1; // 1:1, full native resolution
      const sources = await desktopCapturer.getSources({
        types: ["screen"],
        thumbnailSize: {
          width: Math.round(width * scale),
          height: Math.round(height * scale),
        },
      });

      const primary = sources.find((s) => s.display_id) ?? sources[0];
      if (!primary || primary.thumbnail.isEmpty()) {
        return { success: false as const, error: "No screen source available" };
      }

      // Downscale to keep the payload reasonable for the LLM (max ~1600px long edge)
      const maxLongEdge = 1600;
      const longEdge = Math.max(width, height);
      const img =
        longEdge > maxLongEdge
          ? primary.thumbnail.resize({
              width: Math.round(width * (maxLongEdge / longEdge)),
              height: Math.round(height * (maxLongEdge / longEdge)),
            })
          : primary.thumbnail;

      const dataUrl = img.toDataURL(); // image/png base64
      return { success: true as const, dataUrl };
    } catch (err) {
      return {
        success: false as const,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  });
}

const SHORTCUT_RETRY_MS = 3000;

/** Global hotkeys are exclusive system-wide: if another app (e.g. a second
 *  copy of this overlay) holds the accelerator, `register` returns false
 *  without throwing. Keep retrying so we take it over once it is released. */
function registerShortcutWithRetry(
  accelerator: string,
  handler: () => void,
): void {
  const attempt = () => {
    try {
      if (globalShortcut.isRegistered(accelerator)) return;
      if (globalShortcut.register(accelerator, handler)) return;
    } catch (err) {
      console.error(`Failed to register global shortcut ${accelerator}:`, err);
      return;
    }
    setTimeout(attempt, SHORTCUT_RETRY_MS);
  };
  attempt();
}

/** Register the global hotkey that captures the screen and focuses the
 *  Ask AI tab. Works even when another app (Zoom, browser, etc.) has
 *  focus, so the user can trigger from the interview without switching
 *  windows. */
export function registerCaptureAndAskShortcut(getWindow: WindowAccessor): void {
  registerShortcutWithRetry("CommandOrControl+Shift+1", () => {
    const w = getWindow();
    if (!w) return;
    if (!w.isVisible()) w.show();
    w.focus();
    w.webContents.send("screen:capture-and-ask");
  });
}

/** Register the global hotkey that toggles the overlay's visibility.
 *  Because the window is hidden from the taskbar (skipTaskbar), a minimized
 *  or hidden window has no taskbar button to click — this hotkey is the
 *  primary way to bring it back. Works from any app (Zoom, browser, etc.).
 *  Pressing it when visible hides the window; pressing it when hidden shows
 *  and focuses it. */
export function registerToggleWindowShortcut(getWindow: WindowAccessor): void {
  registerShortcutWithRetry("CommandOrControl+Shift+Space", () => {
    const w = getWindow();
    if (!w) return;
    // Treat a minimized OR hidden window as "not shown" so a single
    // hotkey reliably restores it in both cases.
    const shown = w.isVisible() && !w.isMinimized();
    if (shown) {
      w.hide();
    } else {
      if (w.isMinimized()) w.restore();
      w.show();
      w.focus();
    }
  });
}
