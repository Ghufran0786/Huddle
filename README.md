# Huddle: Real-time AI Interview Copilot

Huddle is a desktop overlay (Windows and macOS) that listens to your interview, transcribes it live, and writes the answer you should say, in first person and tailored to **your resume** and **the job description** of the interview.

- **Live transcription** of both sides of the call (Deepgram).
- **Copilot answers**: you get a full spoken answer to the interviewer's latest question. It uses the whole meeting transcript as context, so follow-ups like "why did you choose that?" get answered correctly.
- **Ask AI chat**: type questions or commands (`Explain`, `Deep Dive`, `Code`, `Follow-up`, `Mock Interview`). You can also send a screenshot of a coding problem.
- **A new session every launch**: each time the app starts it asks for your resume and the job description. Every answer in that session is tailored to them.
- **Self-hosted**: you deploy your own backend on Cloudflare (the free tier is enough) and use your own Deepgram and OpenRouter keys. Your data and keys stay in your own accounts.

---

## How it works

```
Huddle desktop app  ──HTTPS──▶  Your Cloudflare Worker  ──▶  OpenRouter (the model you pick)
  (Electron + Next.js)           (D1 database + KV)      ──▶  Deepgram (speech to text)
```

The desktop app never holds an API key. Your keys live as encrypted secrets in **your** Cloudflare Worker.

---

## What you need

| Thing | Where | Cost |
|---|---|---|
| Windows 10/11 or macOS | | |
| [Git](https://git-scm.com/downloads) | | free |
| [Node.js 20+](https://nodejs.org/) | | free |
| [Bun](https://bun.sh/) | Windows: `powershell -c "irm bun.sh/install.ps1 \| iex"` · macOS: `curl -fsSL https://bun.sh/install \| bash` | free |
| A Cloudflare account | <https://dash.cloudflare.com/sign-up> | the free plan works |
| A Deepgram API key | <https://console.deepgram.com/> → API Keys → Create a New API Key | new accounts get free credit |
| An OpenRouter API key | <https://openrouter.ai/keys> → Create Key (add a few dollars of credit at <https://openrouter.ai/credits>) | pay per use |

Check the installs:

```bash
git --version
node --version
bun --version
```

---

## Step 1: Clone the repo and install dependencies

```bash
git clone https://github.com/Ghufran0786/Huddle.git
cd Huddle
bun install
cd realtime-worker-api
bun install
```

Stay in the `realtime-worker-api` folder for Steps 2 and 3.

---

## Step 2: Deploy your backend (Cloudflare Worker)

### 2.1 Log in to Cloudflare

```bash
bunx wrangler login
```

A browser window opens. Click **Allow**.

### 2.2 Create the database

```bash
bunx wrangler d1 create huddle-db
```

The output contains a line like `database_id = "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"`. Copy the value.

### 2.3 Create the KV namespace

```bash
bunx wrangler kv namespace create CONFIG_KV
```

The output contains a line like `id = "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"`. Copy the value.

### 2.4 Edit `realtime-worker-api/wrangler.toml`

Open the file and replace the placeholders:

| Setting | Put this |
|---|---|
| `database_id` | the id from 2.2 |
| `id` (under `[[kv_namespaces]]`) | the id from 2.3 |
| `ADMIN_EMAILS` | the email you will sign up with in the app. Admin accounts are approved automatically. |
| `AI_MODEL` | the model that writes your answers (see "Choosing a model" below). The default `openai/gpt-5.4` is fast and smart. |
| `BETTER_AUTH_URL` | leave it for now; you'll fix it in 2.8 |

### 2.5 Create the database tables

```bash
bunx wrangler d1 migrations apply huddle-db --remote
```

Type `y` when asked.

### 2.6 Add your secrets

Each command asks you to paste a value. The value is stored encrypted in Cloudflare and never appears in any file.

```bash
# A random string that signs login sessions (generated for you):
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))" | bunx wrangler secret put BETTER_AUTH_SECRET

# Paste your Deepgram API key when asked:
bunx wrangler secret put DEEPGRAM_API_KEY

# Paste your OpenRouter API key (starts with sk-or-) when asked:
bunx wrangler secret put OPENROUTER_API_KEY
```

If a secret command says the Worker doesn't exist yet, run `bunx wrangler deploy` once and then repeat the secret commands.

### 2.7 Deploy

```bash
bunx wrangler deploy
```

On your first deploy Cloudflare may ask you to pick a `workers.dev` subdomain. Pick any name.

At the end the deploy prints your Worker URL, for example:

```
https://huddle-api.your-name.workers.dev
```

Copy it. This is **your backend URL**.

### 2.8 Set the auth URL and redeploy

In `wrangler.toml`, set `BETTER_AUTH_URL` to your backend URL from 2.7, then deploy again:

```bash
bunx wrangler deploy
```

### 2.9 Check that it works

Open `https://huddle-api.your-name.workers.dev/api/health` in a browser (use your own URL). You should see JSON with `"database":{"ok":true}`.

---

## Step 3: Choosing a model

Any model on <https://openrouter.ai/models> works. Copy its id, for example `openai/gpt-5.4`, and set it in `wrangler.toml`:

```toml
AI_MODEL = "openai/gpt-5.4"
```

Then run `bunx wrangler deploy` again. The change applies right away; you don't need to rebuild the app.

Some options:

| Model id | Notes |
|---|---|
| `openai/gpt-5.4` | the default; fast, smart, and cheap thanks to prompt caching |
| `openai/gpt-5.1` | a bit cheaper, still very good |
| `google/gemini-2.5-flash` | very fast and cheap |
`openai/*` models are requested on OpenRouter's priority tier for lower latency, which costs a little more per token.

You can use any OpenAI-compatible provider instead of OpenRouter. Put its key in `OPENROUTER_API_KEY` and add `AI_BASE_URL = "https://api.your-provider.com/v1"` to `[vars]`.

---

## Step 4: Point the desktop app at your backend

Go back to the project root (the `Huddle` folder):

```bash
cd ..
```

Create a file named **`.env.local`** in the project root with this single line, using your own URL from Step 2.7:

```
NEXT_PUBLIC_BACKEND_API_URL=https://huddle-api.your-name.workers.dev
```

On Windows you can create it with:

```powershell
Set-Content -Path .env.local -Value "NEXT_PUBLIC_BACKEND_API_URL=https://huddle-api.your-name.workers.dev"
```

The URL is baked into the app at build time. If you change it later, rebuild (Step 5).

---

## Step 5: Build and install the desktop app

**Windows:**

```bash
bun run electron:build:win
```

The installer appears in the `dist` folder as `Huddle-<version>-win-x64.exe`. Double-click it to install. The app isn't code-signed, so Windows SmartScreen may warn you: click **More info**, then **Run anyway**.

**macOS (Apple Silicon):**

```bash
bun run electron:build
```

Open the `.dmg` in `dist` and drag Huddle to Applications. The app isn't signed, so on first launch run this once:

```bash
xattr -cr /Applications/Huddle.app
```

**Run without building (development mode):**

```bash
bun run electron:dev:win   # Windows
bun run electron:dev       # macOS
```

---

## Step 6: First launch

1. Open **Huddle**.
2. Click **Sign up** and use the **same email** you put in `ADMIN_EMAILS`. That account is approved automatically.
3. The **New interview** screen opens:
   - **Resume**: upload a PDF, DOCX or TXT file, or paste the text. It's pre-filled from your last session, and you can replace it.
   - **Job description**: paste the full JD for this interview. **Use last JD** brings back the previous one.
4. Click **Start interview**.
5. Start listening, allow microphone and screen or system-audio access when asked, and join your call. Copilot answers appear as the interviewer speaks.

The app asks for the resume and JD **every time it starts**. To switch to another interview without restarting, click the **↻ (New interview)** button next to your name in the title bar.

### Keyboard shortcuts

| Action | Windows | macOS |
|---|---|---|
| Show or hide the overlay (works anywhere) | Ctrl+Shift+Space | ⌘⇧Space |
| Screenshot to Ask AI (works anywhere) | Ctrl+Shift+1 | ⌘⇧1 |
| Generate a Copilot answer | Ctrl+Enter | ⌘Enter |
| Summarize the transcript | Ctrl+Shift+Enter | ⌘⇧Enter |
| New Ask AI chat | Ctrl+Shift+N | ⌘⇧N |

On Windows the app runs as a background process: it doesn't show on the taskbar, and you bring it back with Ctrl+Shift+Space.

---

## Letting other people use your backend (optional)

New sign-ups that aren't in `ADMIN_EMAILS` wait for approval. To approve someone, run this from `realtime-worker-api`:

```bash
bunx wrangler d1 execute huddle-db --remote --command "UPDATE user SET isApproved = 1 WHERE email = 'friend@example.com'"
```

Or add their email to `ADMIN_EMAILS` (comma-separated) and redeploy **before** they sign up.

Keep in mind that everyone you approve spends your Deepgram and OpenRouter credit.

---

## Customizing answers (optional)

- **The answer style and length rules** are in `realtime-worker-api/src/lib/prompt.ts`.
- **Prep notes you want in every session**, whatever the resume (for example a project you always want to talk about in depth), go in `CUSTOM_KNOWLEDGE` in `realtime-worker-api/src/lib/knowledge-base.ts`.

After editing either file, run `bunx wrangler deploy` from `realtime-worker-api`. The app doesn't need a rebuild.

---

## Updating

```bash
git pull
bun install
cd realtime-worker-api
bun install
bunx wrangler d1 migrations apply huddle-db --remote
bunx wrangler deploy
cd ..
bun run electron:build:win   # or electron:build on macOS
```

The app has no auto-updater. Install the newly built installer over the old one.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| The build stops with `NEXT_PUBLIC_BACKEND_API_URL is not set` | Create `.env.local` (Step 4). |
| "Failed to fetch", or sign-in does nothing | Check that the URL in `.env.local` exactly matches your Worker URL (https, no trailing slash) and that `/api/health` works, then rebuild the app. Also check that `BETTER_AUTH_URL` in `wrangler.toml` is the same URL. |
| Stuck on "Waiting for approval" | You signed up with an email that isn't in `ADMIN_EMAILS`. Approve it with the SQL command above. |
| No transcription | Check the `DEEPGRAM_API_KEY` secret (`bunx wrangler secret list`) and your Deepgram balance. Allow microphone and screen-recording permissions. |
| Answers fail or say the model isn't available | Check the `AI_MODEL` id on openrouter.ai, your OpenRouter credit, and the `OPENROUTER_API_KEY` secret. Live Worker logs: `bunx wrangler tail`. |
| You use a custom domain instead of `workers.dev` | Add your domain wherever `https://*.workers.dev` appears in `electron/security/csp.ts`, `electron/security/csp.js`, `app/layout.tsx` and `next.config.mjs`, then rebuild. |

---

## Privacy and security

- API keys are Cloudflare secrets, so they never sit in the repo or inside the desktop app.
- Your resume, JD and notes are stored in **your own** D1 database.
- `.env.local` and `.dev.vars` are git-ignored. Never commit them.
- Analytics are off unless you set `NEXT_PUBLIC_POSTHOG_KEY` in `.env.local`.

---

## Credits and license

Based on [Realtime Interview Copilot](https://github.com/innovatorved/realtime-interview-copilot) by Ved Gupta. Licensed under the Apache License 2.0 (see `LICENSE`).
