#!/usr/bin/env node

/**
 * generate-icons.js
 *
 * Generates all required icon assets from a master source PNG using sharp.
 * Produces multi-resolution PNGs for web/Electron and a Windows .ico file
 * with embedded PNG layers (Vista+ format).
 *
 * Usage:  node scripts/generate-icons.js [source.png]
 * Default source: "Minimalist Huddle Chat Icon.png" in the repo root.
 */

const fs = require("fs");
const path = require("path");
const sharp = require("sharp");

const root = path.resolve(__dirname, "..");
const defaultSource = path.join(root, "Minimalist Huddle Chat Icon.png");
const source = process.argv[2]
  ? path.resolve(process.argv[2])
  : defaultSource;

if (!fs.existsSync(source)) {
  console.error(`Source image not found: ${source}`);
  process.exit(1);
}

const iconsDir = path.join(root, "public", "icons");
const appDir = path.join(root, "app");

/** PNG targets: [filename, size] */
const pngTargets = [
  ["favicon-16x16.png", 16],
  ["favicon-32x32.png", 32],
  ["apple-touch-icon.png", 180],
  ["android-chrome-192x192.png", 192],
  ["android-chrome-512x512.png", 512],
];

/** ICO layers (sizes to embed as PNG inside the .ico container) */
const icoSizes = [16, 24, 32, 48, 64, 128, 256];

/**
 * Pack multiple PNG buffers into a Windows .ico file (Vista+ PNG-in-ICO).
 * Each directory entry points to a raw PNG buffer.
 */
function packIco(pngBuffers) {
  const count = pngBuffers.length;
  const headerSize = 6;
  const dirEntrySize = 16;
  const dirSize = dirEntrySize * count;

  let dataOffset = headerSize + dirSize;
  const dirEntries = [];
  for (const buf of pngBuffers) {
    dirEntries.push({ offset: dataOffset, size: buf.length });
    dataOffset += buf.length;
  }

  const totalSize = dataOffset;
  const ico = Buffer.alloc(totalSize);
  let pos = 0;

  // ICO header: reserved(2) + type 1=ICO(2) + count(2)
  ico.writeUInt16LE(0, pos); pos += 2;
  ico.writeUInt16LE(1, pos); pos += 2;
  ico.writeUInt16LE(count, pos); pos += 2;

  // Directory entries
  for (let i = 0; i < count; i++) {
    const size = icoSizes[i];
    const w = size >= 256 ? 0 : size;
    const h = size >= 256 ? 0 : size;
    ico.writeUInt8(w, pos); pos += 1;          // width  (0 = 256)
    ico.writeUInt8(h, pos); pos += 1;          // height (0 = 256)
    ico.writeUInt8(0, pos); pos += 1;          // color palette
    ico.writeUInt8(0, pos); pos += 1;          // reserved
    ico.writeUInt16LE(1, pos); pos += 2;       // color planes
    ico.writeUInt16LE(32, pos); pos += 2;      // bits per pixel
    ico.writeUInt32LE(dirEntries[i].size, pos); pos += 4;  // data size
    ico.writeUInt32LE(dirEntries[i].offset, pos); pos += 4; // data offset
  }

  // Image data
  for (const buf of pngBuffers) {
    buf.copy(ico, pos);
    pos += buf.length;
  }

  return ico;
}

async function main() {
  console.log(`Source: ${source}`);
  fs.mkdirSync(iconsDir, { recursive: true });

  // Generate PNG targets
  for (const [filename, size] of pngTargets) {
    const outPath = path.join(iconsDir, filename);
    await sharp(source)
      .resize(size, size, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .ensureAlpha()
      .png()
      .toFile(outPath);
    const stat = fs.statSync(outPath);
    console.log(`  ${filename} (${size}x${size}) -> ${stat.size} bytes`);
  }

  // Generate ICO layers — must be RGBA for Next.js image processing
  const icoBuffers = [];
  for (const size of icoSizes) {
    const buf = await sharp(source)
      .resize(size, size, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .ensureAlpha()
      .png()
      .toBuffer();
    icoBuffers.push(buf);
  }

  // Pack and write favicon.ico
  const icoData = packIco(icoBuffers);

  const faviconPublic = path.join(iconsDir, "favicon.ico");
  fs.writeFileSync(faviconPublic, icoData);
  console.log(`  favicon.ico (${icoSizes.join(",")}) -> ${icoData.length} bytes`);

  // Copy to app/favicon.ico (Next.js App Router root)
  const faviconApp = path.join(appDir, "favicon.ico");
  fs.copyFileSync(faviconPublic, faviconApp);
  console.log(`  app/favicon.ico (copy) -> ${icoData.length} bytes`);

  console.log("Done.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
