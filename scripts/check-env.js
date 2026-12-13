/**
 * Fails the desktop build early when the backend URL is missing, so you
 * don't ship an app that can't reach your Cloudflare Worker.
 */
const fs = require("node:fs");
const path = require("node:path");

const KEY = "NEXT_PUBLIC_BACKEND_API_URL";

function readFromEnvFiles() {
  for (const name of [".env.production.local", ".env.local", ".env.production", ".env"]) {
    const file = path.join(__dirname, "..", name);
    if (!fs.existsSync(file)) continue;
    const line = fs
      .readFileSync(file, "utf8")
      .split(/\r?\n/)
      .find((l) => l.trim().startsWith(`${KEY}=`));
    if (line) return line.slice(line.indexOf("=") + 1).trim().replace(/^["']|["']$/g, "");
  }
  return "";
}

const value = (process.env[KEY] || readFromEnvFiles()).trim();

if (!value) {
  console.error(
    `\n[check-env] ${KEY} is not set.\n` +
      `Create a .env.local file in the project root containing:\n` +
      `  ${KEY}=https://huddle-api.<your-subdomain>.workers.dev\n` +
      `(the URL printed by "wrangler deploy"). See README step 4.\n`,
  );
  process.exit(1);
}

if (!/^https:\/\/[^\s/]+/.test(value) && !value.startsWith("http://localhost")) {
  console.error(`\n[check-env] ${KEY} must be an https:// URL, got: ${value}\n`);
  process.exit(1);
}

console.log(`[check-env] Backend: ${value}`);
