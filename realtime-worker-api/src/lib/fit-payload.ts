/** Size-fitting for /api/completion payloads. Oversized input is trimmed to
 *  the caps instead of rejected, so a long session can never fail a live
 *  answer on length. Pure functions, no I/O. */

const TRIM_MARKER = "\n[... trimmed to fit ...]\n";
const ASK_BLOCK_START = '--- RECENT "ASK AI" WORK';
const ASK_BLOCK_END = "--- END RECENT ASK AI WORK ---";
/** Below this, a trimmed Ask AI block is too small to be useful; drop it. */
const MIN_ASK_BODY_CHARS = 1500;

/** Keep the start and the end of `text` (40% / 60%), dropping the middle. */
export function clipMiddle(text: string, max: number): string {
  if (text.length <= max) return text;
  if (max <= TRIM_MARKER.length) return text.slice(text.length - max);
  const room = max - TRIM_MARKER.length;
  const head = Math.floor(room * 0.4);
  const tail = room - head;
  return `${text.slice(0, head)}${TRIM_MARKER}${text.slice(text.length - tail)}`;
}

/** Fit the background (notes + resume + JD + recent Ask AI work). The Ask AI
 *  block is shrunk first, oldest exchanges first, then dropped; only if the
 *  rest still doesn't fit is it clipped in the middle. */
export function fitBackground(bg: string, max: number): string {
  if (bg.length <= max) return bg;
  const start = bg.indexOf(ASK_BLOCK_START);
  const end = start >= 0 ? bg.indexOf(ASK_BLOCK_END, start) : -1;
  if (start >= 0 && end > start) {
    const newline = bg.indexOf("\n", start);
    const bodyStart = newline >= 0 && newline < end ? newline + 1 : end;
    const body = bg.slice(bodyStart, end);
    const excess = bg.length - max;
    if (body.length - excess - 1 >= MIN_ASK_BODY_CHARS) {
      return `${bg.slice(0, bodyStart)}…${body.slice(excess + 1)}${bg.slice(end)}`;
    }
    const withoutAsk = `${bg.slice(0, start)}${bg.slice(end + ASK_BLOCK_END.length)}`.trim();
    return clipMiddle(withoutAsk, max);
  }
  return clipMiddle(bg, max);
}

export interface FitChatMessage {
  role: "user" | "assistant";
  text: string;
  images?: string[];
}

/** Keep the newest `maxCount` turns, starting on a user turn (the first user
 *  turn carries the system prompt), and clip each message to `maxChars`. */
export function fitChatMessages<T extends FitChatMessage>(
  messages: T[],
  maxCount: number,
  maxChars: number,
): T[] {
  let kept = messages.slice(-Math.max(1, maxCount));
  while (kept.length > 1 && kept[0].role !== "user") kept = kept.slice(1);
  return kept.map((m) =>
    m.text.length > maxChars ? { ...m, text: clipMiddle(m.text, maxChars) } : m,
  );
}
