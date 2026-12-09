# Scholar Compass

Discover academic opportunities, track applications and professor outreach, and tailor your CV with AI.
You deploy it, open the site, and finish setup in the browser by pasting your own API keys.

> **Project status:** feature-complete (Phases 0–12, see `docs/PLAN.md`). How to use it: `docs/USER_GUIDE.md`.
> How to run and maintain it: `docs/RUNBOOK.md`.

**What it does**

- Grounded AI discovery of programs, scholarships, funded positions and supervisors (facts quoted from official
  pages; emails never guessed), a shared catalog, and an applications board with deadlines and a calendar feed.
- Professor outreach: email drafting, Mark sent, follow-ups, and read-only Gmail/Outlook import with reply and
  bounce detection.
- Contextual AI chat with Apply-to-confirm tools, an AI Coach, Copy context, and global search (Ctrl+K).
- Documents with text extraction and OCR; projects with bidirectional links; LaTeX CVs with immutable versions,
  tailoring with a fact check, compile/repair/diff; statements; a 50/50 application workspace.
- Credits, plans and manual payments with idempotent admin approval; your own API keys work too.
- A full admin console: overview, user 360 and read-only "view as", AI logs, payments, catalog, system health,
  audit log. Reminders, auto-recommendations, retention and backups run on a schedule.

**What it doesn't do:** send email for you (you send it; Mark sent records it), take card payments (manual
transfers are approved by an admin), or ship with sample data (you create plans, prices and receiving accounts).

There are two ways to run it:

- **A. Managed (recommended):** Vercel + Neon Postgres + Cloudflare R2, with the LaTeX worker on Fly.io or Render.
- **B. Self-host:** one VPS running everything with Docker Compose, with automatic HTTPS from Caddy.

---

## Before you start: generate your secrets

You need four random secrets. With Node.js 22+ and pnpm installed, run this from the project folder:

```bash
pnpm install
pnpm secrets:generate
```

Keep the output somewhere safe, such as a password manager.

| Secret | What it is for |
|---|---|
| `AUTH_SECRET` | Signs login sessions |
| `KEY_ENCRYPTION_SECRET` | Encrypts stored API keys. **If you lose it, stored keys cannot be recovered.** |
| `SETUP_TOKEN` | You type it once on `/setup` to prove you are the owner |
| `LATEX_WORKER_SECRET` | Lets the app, and only the app, call the LaTeX compile worker |

---

## Path A: Managed (Vercel + Neon)

### 1. Create the database on Neon

1. Sign up at [neon.tech](https://neon.tech) and create a project named `scholar-compass`.
2. The project starts with a branch called `main`. This is **production**.
3. In the Neon console, open **Branches → Create branch** and create two more branches from `main`:
   - `dev`, for running the app on your own computer
   - `test`, for automated tests
4. For each branch, open **Connect** and copy two connection strings:
   - the **pooled** string, whose host contains `-pooler`. This becomes `DATABASE_URL`.
   - the **direct** string, with the pooling toggle off. This becomes `DIRECT_DATABASE_URL`.

   Both strings must end with `?sslmode=require`. Neon includes it by default.

| Where | `DATABASE_URL` | `DIRECT_DATABASE_URL` |
|---|---|---|
| Vercel (production) | `main` pooled | `main` direct |
| Your computer (`.env`) | `dev` pooled | `dev` direct |
| Tests (`TEST_DATABASE_URL`) | `test` direct | — |

### 2. Run it locally first (optional but recommended)

```bash
cp .env.example .env          # then fill in the values
pnpm env:check                # tells you exactly what is missing or weak
pnpm db:migrate               # creates the database structure on your dev branch
pnpm dev                      # open http://localhost:3000
```

`http://localhost:3000/api/health` should report `"status":"ok"`. The first request after the database has been
idle can take about a second while Neon wakes up. That is normal.

### 3. Deploy to Vercel

Full step-by-step instructions, covering R2 storage and the LaTeX worker, are added in Phase 12. The short
version is below.

1. Push this repository to GitHub and import it in Vercel.
2. In **Settings → Environment Variables**, add every variable from `.env.example` that has a value in your
   `.env`, using the `main` branch strings for the database.
3. Run `pnpm db:migrate` once against `main`, with `DIRECT_DATABASE_URL` set to the `main` direct string.
4. Deploy, then open your site. You will be sent to `/setup`. See **First-time setup** below.

**Background jobs (optional, recommended).** Professor and opportunity searches run without any extra service:
they continue in the same server process after the page responds. For durable runs that survive a restart, and
for the weekly re-checks of saved professors and opportunities, connect [Inngest](https://www.inngest.com):

1. Create an Inngest app, then install the Inngest integration in Vercel (it sets `INNGEST_EVENT_KEY` and
   `INNGEST_SIGNING_KEY`), or copy both keys into the Vercel environment variables yourself.
2. Redeploy, then sync the app in Inngest with the URL `https://<your domain>/api/inngest`.

Locally, run `npx inngest-cli@latest dev -u http://localhost:3000/api/inngest` and set `INNGEST_DEV=1` in `.env`.

**Pages that need JavaScript.** Deep professor searches can render such pages with the headless browser worker in
`workers/fetch` (Playwright). Vercel cannot run it; host it on any container service and set `FETCH_WORKER_URL`
and `FETCH_WORKER_SECRET`. Without it those pages are skipped and listed in the research report.

---

## First-time setup (both paths)

1. Open your site. Every page sends you to `/setup` until setup is finished.
2. Enter your `SETUP_TOKEN`. This proves you are the person who deployed the site.
3. Create the **owner** account: your name, email and a password of at least 12 characters.
4. Turn on two-factor authentication. Scan the QR code with an authenticator app such as Google
   Authenticator, 1Password or Aegis, then enter the 6-digit code. **Save the 10 recovery codes** somewhere
   safe. Each one works once if you lose your phone.
5. Set the site name, support email, default currency and, if storage is configured, a logo.
6. Choose who can use the site: **Private** (only you), **Invite-only**, **Allowlist** (for example
   `*.youruni.edu`) or **Public**. You can change this later in **Admin → Access**.
7. Add your AI provider keys (optional; you can skip and add them in **Admin → AI → Keys**). Each key is
   tested right away and encrypted before it is stored.
8. Choose the key policy: **Platform keys only**, **Bring your own key**, or **Hybrid** (users' keys first,
   yours otherwise). Optionally set a monthly budget for your keys.
9. Pick the default model. It is Claude Opus 5.5 unless you change it. "Load models" fetches the current list
   from the provider.
10. Review the health check and press **Finish setup**. `/setup` is then locked for good.

Email (for password resets), Google sign-in and Cloudflare Turnstile are optional. Set them up in
**Admin → Site settings**.

**Mailbox import (optional).** Users can import the outreach they already sent from Gmail or Outlook (read-only).

- *Gmail* reuses the Google sign-in client. In Google Cloud Console, enable the **Gmail API**, add the
  `https://www.googleapis.com/auth/gmail.readonly` scope to the OAuth consent screen, and add the redirect URI
  `https://<your domain>/api/mailbox/callback/gmail`. While the consent screen is in "Testing", add each user as a
  test user; `gmail.readonly` is a restricted scope, so a public app needs Google's verification.
- *Outlook / Microsoft 365*: register an app in Microsoft Entra ID (platform **Web**, redirect URI
  `https://<your domain>/api/mailbox/callback/outlook`), add the delegated permissions `Mail.Read`, `User.Read` and
  `offline_access`, create a client secret, and enter the client ID, secret and tenant (`common` for any account)
  in **Admin → Site settings → Mailbox import**.
- Imported mail is private to each user unless the owner turns on administrator visibility there; users see the
  current setting before they connect. Turn the whole feature on or off under **Admin → Access**.

---

## Path B: Self-host with Docker Compose

You need a Linux server with Docker installed, and a domain name if you want HTTPS.

```bash
git clone <your fork> scholar-compass && cd scholar-compass
cp .env.compose.example .env           # fill in every value, using pnpm secrets:generate or openssl rand -base64 32
docker compose up -d --build           # first build downloads TeX Live and takes a while
```

This starts the following services:

| Service | Purpose |
|---|---|
| `postgres` | Postgres 17 with pgvector. Data is kept in the `pgdata` volume. |
| `minio` + `minio-init` | S3-compatible private file storage |
| `latex` | Sandboxed LaTeX compiler with no internet access |
| `fetch` | Headless browser that renders official pages needing JavaScript. It refuses private addresses. |
| `inngest` | Self-hosted Inngest server: durable research runs and weekly re-checks |
| `migrate` | Applies database migrations, then exits |
| `backup` | Nightly `pg_dump` (02:00 UTC) into the bucket under `backups/`, 14 days kept |
| `app` | The website, on `127.0.0.1:3000`. Without Inngest it also runs reminders, auto-recommendations, retention and plan expiry on a timer |
| `ops` (profile `ops`) | Runs operator commands on demand, e.g. `docker compose --profile ops run --rm ops pnpm admin:reset-2fa you@example.com` |

To serve the site publicly with automatic HTTPS:

1. Point your domain's DNS A record at the server.
2. Set `DOMAIN` and `APP_URL` in `.env`.
3. Run `docker compose --profile https up -d`.

Caddy obtains and renews the certificate for you.

The LaTeX image uses the full TeX Live distribution, which is about 5 GB. If disk space is tight, set
`TEXLIVE_IMAGE=texlive/texlive:latest-medium` in `.env`. Some CV templates may then fail to compile.

---

## Development

```bash
pnpm dev          # development server
pnpm typecheck    # type checking
pnpm lint         # linting, including architecture guardrails
pnpm test         # unit tests; DB tests run when TEST_DATABASE_URL is set
pnpm e2e          # browser tests; WIPES the TEST_DATABASE_URL database first
pnpm build        # production build
```

See `CLAUDE.md` for the architecture and conventions, and `docs/DECISIONS.md` for why things are the way they
are.

## Recovery

Run these from the project folder with the production `.env` loaded. With Docker, prefix them with
`docker compose --profile ops run --rm ops` (for example `docker compose --profile ops run --rm ops pnpm admin:reset-2fa you@example.com`).
Every `admin:*` command is recorded in the audit log. Step-by-step procedures are in `docs/RUNBOOK.md`.

| Problem | Command |
|---|---|
| Lost your phone and your recovery codes | `pnpm admin:reset-2fa you@example.com`. Sign in with your password and set up 2FA again. |
| Forgot your password and email is not configured | `pnpm admin:reset-password you@example.com`. Prints a one-time reset link. |
| Need another administrator | `pnpm admin:promote person@example.com`, or `pnpm admin:create person@example.com "Full Name"` |
| Need to rerun the setup wizard | `pnpm admin:reset-setup`. Existing accounts are kept. |
| Back up the database now | `pnpm db:backup`. Needs `pg_dump`. Writes to your bucket, or to `./backups`. |

- **Database:** Neon keeps point-in-time history, so use **Restore** in the Neon console first. The Docker stack
  makes a nightly backup into the bucket; restoring is described in `docs/RUNBOOK.md`.
- **Lost `KEY_ENCRYPTION_SECRET`:** stored API keys cannot be decrypted. Re-enter them after setting a new secret.

### Rotating the encryption key

Rotate if `KEY_ENCRYPTION_SECRET` may have leaked. Run the command with the new environment loaded.

1. Generate a new secret with `pnpm secrets:generate`.
2. Set `KEY_ENCRYPTION_PREVIOUS="1:<your old secret>"`. Use the old version number. Separate several old keys
   with commas.
3. Put the new secret in `KEY_ENCRYPTION_SECRET` and set `KEY_ENCRYPTION_KEY_VERSION=2` (one higher than
   before).
4. Deploy, then run `pnpm keys:rotate-master` (or press **Rotate master key** in Admin → System). It re-encrypts
   every API key, 2FA secret, mailbox token and settings secret with the new key, then prints counts.
5. Once it reports 0 failures, remove `KEY_ENCRYPTION_PREVIOUS`.
