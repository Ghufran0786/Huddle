/** Your deployed Cloudflare Worker URL, set in `.env.local` before building:
 *  NEXT_PUBLIC_BACKEND_API_URL=https://huddle-api.<your-subdomain>.workers.dev */
export const BACKEND_API_URL = (
  process.env.NEXT_PUBLIC_BACKEND_API_URL ?? ""
).replace(/\/+$/, "");
