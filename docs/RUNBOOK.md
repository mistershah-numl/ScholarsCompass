# Scholar Compass — operations runbook

For the person running the site. Deployment itself is in `README.md`; this file covers day-to-day operation,
recovery and maintenance. Commands run from the project folder with the production `.env` loaded. With Docker,
prefix them with `docker compose --profile ops run --rm ops`.

## 1. Daily checks (5 minutes)

1. **Admin → Overview:** failed jobs (24 h), pending payments, platform AI spend against the budget, keys failing.
2. **Admin → Payments:** review proofs waiting longer than a day.
3. **Admin → System:** every health line should be OK or deliberately "Not set up". Retry failed documents,
   compiles and mailbox syncs from the same page.
4. **Notifications (bell):** admins get "budget at 80%", "budget reached", "N background jobs failed" and new
   payment/catalog-report notices.

## 2. Scheduled work

| What | When | Runs in |
|---|---|---|
| Deadline and follow-up reminders | Hourly; each user gets them at 08:00 local time | Inngest `hourly-automation`, or the in-process scheduler |
| Auto-recommendations | Hourly; slots at 07:00 and 18:00 local time | same |
| Retention, alerts, plan expiry | Daily 03:30 UTC | Inngest `daily-maintenance`, or in-process |
| Stale run/document sweeps | Every 15 minutes | Inngest `stale-run-sweeper`, or in-process |
| Mailbox sync | Daily 05:00 UTC | Inngest `daily-mailbox-sync`, or in-process (daily) |
| Professor and opportunity re-checks | Mondays | Inngest weekly crons, or in-process (Mondays) |
| Database backup (Docker) | Daily 02:00 UTC | `backup` service |

Without Inngest the app server runs these itself (a Postgres advisory lock stops two instances doing the same
work). On serverless hosting (Vercel) use Inngest: functions sleep between requests. To stop an instance from
running the timer, set `DISABLE_IN_PROCESS_SCHEDULER=1`.

**Retention** (daily): AI prompt/response bodies after the days set in Admin → AI → Policy (default 30);
notifications after 90 days; expired sessions; old rate-limit counters; unsubmitted payment drafts after 30
days; data-export ZIPs after 24 hours; audit events only if the owner set a period in Admin → Audit log (minimum
90 days; blank keeps everything).

## 3. Backups and restore

**Neon (managed path):** Neon keeps point-in-time history. To restore: Neon console → your project → Branches →
Restore to a time before the problem, or create a branch at that time and point `DATABASE_URL` at it.

**Docker (self-host):** the `backup` service writes `backups/scholar-compass-<time>.sql.gz` to the bucket every
night and keeps 14 days (`BACKUP_HOUR_UTC`, `BACKUP_KEEP_DAYS` in `.env`). Manual backup any time:
`pnpm db:backup` (needs the PostgreSQL 17 client; writes to the bucket, or `./backups` without one).

Restore a dump into an **empty** database:

```bash
# 1. Stop the app so nothing writes during the restore
docker compose stop app
# 2. Download the dump from MinIO (console on :9001, or mc), then:
gunzip -c scholar-compass-<time>.sql.gz | docker compose exec -T postgres psql -U scholar -d scholar_compass
# 3. Start again; migrations newer than the dump are applied by the migrate service
docker compose up -d migrate app
```

Restoring over a non-empty database: drop and recreate it first (`dropdb` / `createdb`), then load the dump.
Files (documents, CV PDFs, proofs) live in the bucket, not in the dump: back up the MinIO volume (`miniodata`)
or mirror the bucket (`mc mirror`) as well.

**Test a restore** every few months on a scratch database; a backup you have never restored is a hope.

## 4. Recovery

| Problem | Fix |
|---|---|
| Owner lost phone and recovery codes | `pnpm admin:reset-2fa you@example.com`, then sign in and enrol 2FA again |
| Forgot password, no email configured | `pnpm admin:reset-password you@example.com` prints a one-time link |
| Need another admin | `pnpm admin:promote person@example.com` (existing account) or `pnpm admin:create person@example.com "Name"` |
| Setup wizard must run again | `pnpm admin:reset-setup` (accounts are kept) |
| Site stuck in maintenance | Admin → System → Turn maintenance off, or Admin → Access |
| Everyone must be signed out (suspected breach) | Admin → System → Revoke all sessions (fresh 2FA) |
| App refuses to start | It prints which `.env` value is missing or weak. `pnpm env:check` validates without starting |
| "password authentication failed" (28P01) | The database password changed. Update `DATABASE_URL`, `DIRECT_DATABASE_URL` (and `TEST_DATABASE_URL`) |
| Migrations behind | Admin → System shows "N of M applied". Run `pnpm db:migrate` (Docker: `docker compose up migrate`) |

## 5. Rotating secrets

**Master key (`KEY_ENCRYPTION_SECRET`)** — encrypts API keys, 2FA secrets, mailbox tokens and settings secrets.

1. `pnpm secrets:generate` and take a new `KEY_ENCRYPTION_SECRET`.
2. Set `KEY_ENCRYPTION_PREVIOUS="<old version>:<old secret>"`, the new secret, and `KEY_ENCRYPTION_KEY_VERSION`
   one higher.
3. Deploy, then `pnpm keys:rotate-master` (or Admin → System → Rotate master key; the result is in the audit
   log).
4. When it reports everything re-sealed, remove `KEY_ENCRYPTION_PREVIOUS` and deploy again.

**`AUTH_SECRET`** — signs sessions and the "view as" cookie. Changing it signs everyone out. Generate a new one,
deploy.

**Worker secrets** (`LATEX_WORKER_SECRET`, `FETCH_WORKER_SECRET`) — change in both the app and the worker, then
restart both.

**Provider keys** (AI, search, email, Google, Microsoft, Turnstile) — replace them in the admin pages; the old
value is overwritten encrypted. Revoke the old key at the provider.

## 6. Adding or changing providers

| Provider | Where |
|---|---|
| AI models (Anthropic, OpenAI, Google, OpenRouter, Groq) | Admin → AI → Keys (add, test), Models (per-feature model), Prices (per 1M tokens) |
| Web search (Tavily, Brave, Serper) | Admin → AI → Keys |
| Key policy, budgets, per-user limits, prompt logging | Admin → AI → Policy & limits |
| Credit costs per action | Admin → Credits (blank = free) |
| Plans, receiving accounts, default plan | Admin → Plans |
| Email (Resend or SMTP) | Admin → Site settings → Email (send a test) |
| Google sign-in and Gmail import | Admin → Site settings (one Google OAuth client; redirect URIs shown there) |
| Outlook import | Admin → Site settings → Mailbox import (Microsoft Entra app) |
| File storage | `S3_*` variables (R2, S3 or MinIO); restart |
| LaTeX worker / browser worker | `LATEX_WORKER_URL` + secret / `FETCH_WORKER_URL` + secret; restart |
| Background jobs | `INNGEST_EVENT_KEY` + `INNGEST_SIGNING_KEY`, then sync `https://<domain>/api/inngest` in Inngest |

Feature switches (Discovery, Professor finding, Mailbox import, Coach, Contextual chat, Web lookup in chat, CV
tailoring, OCR, Payments, Auto-recommendations) are in Admin → Access: on for everyone, admins only, or off.

## 7. Support work

- **See what a user sees:** Admin → Users → the user → *View as* with a reason. Read-only, 60 minutes, red
  banner, audited. Write mode needs the owner's approval (the owner approves from Admin → Users).
- **Their documents, CVs, AI conversations:** on the user page; every open is audited.
- **Credits:** Admin → Users → the user → Credits: adjust (reason required) or change plan.
- **Payment disputes:** Admin → Payments → the request → Reverse approval (fresh 2FA) takes the credits back.
- **Catalog problems:** Admin → Catalog → reports queue, duplicates, merge, publish.
- **Audit log:** Admin → Audit log, filter and export CSV. Entries cannot be edited or deleted.

## 8. Upgrading

1. Read the commit log for migrations (`drizzle/00xx_*.sql`) and new `.env` variables (`.env.example`).
2. Back up (section 3).
3. Deploy. Vercel: migrations run from your machine with `pnpm db:migrate` against `DIRECT_DATABASE_URL` before
   or right after the deploy. Docker: `docker compose up -d --build` runs the `migrate` service first.
4. Check Admin → System: migrations "M of M applied", health OK.

## 9. Monitoring and logs

- Server logs are JSON (pino) with secrets redacted; `LOG_LEVEL=info` by default. On Docker: `docker compose logs
  -f app`.
- Optional error tracking: set `SENTRY_DSN`.
- AI failures: Admin → AI → Logs → Errors shows the top failing features, providers and messages.

## 10. Security checklist (keep true)

- 2FA on every admin; sensitive admin actions ask for a code from the last 10 minutes.
- `KEY_ENCRYPTION_SECRET`, `AUTH_SECRET`, `SETUP_TOKEN` strong and only in the host's secret store.
- Bucket private; files are only reachable through 5-minute signed links.
- LaTeX and browser workers reachable only from the app (shared secret, internal network).
- Admin key reveal and admin mail visibility are off unless you need them (owner-only switches).
- Review Admin → Audit log after any incident.
