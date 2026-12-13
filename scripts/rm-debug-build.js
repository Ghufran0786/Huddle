#!/usr/bin/env node

// Cross-platform replacement for `rm -f electron/DEBUG_BUILD`.
// Removing this marker guarantees electron-builder produces a RELEASE
// artifact (no auto-opened DevTools) rather than a debug build.

const fs = require("fs");
const path = require("path");

const marker = path.resolve(__dirname, "..", "electron", "DEBUG_BUILD");

try {
  fs.rmSync(marker, { force: true });
  console.log("Removed electron/DEBUG_BUILD marker (release build).");
} catch (err) {
  // force: true already ignores a missing file; anything else is non-fatal
  console.warn("Could not remove DEBUG_BUILD marker:", err.message || err);
}
