# Scholar Compass — Master Build Prompt for Claude Code

> **How to use this file**
> 0. Create a free **Neon** account (neon.tech), make a project named `scholar-compass`, and copy both connection strings: **pooled** for `DATABASE_URL` and **direct** for `DIRECT_DATABASE_URL`.
> 1. Create an empty folder/repo. Put this file at `docs/BUILD_PROMPT.md` and the product spec you already have at `docs/SPEC.md`.
> 2. Open Claude Code in that folder and say:
>    **"Read docs/BUILD_PROMPT.md and docs/SPEC.md completely. Then start Phase 0. Work phase by phase, and don't stop to ask me about routine technical choices."**
> 3. After each phase, Claude Code must report what was built, how to test it, and what's next. You reply "continue".

---

## 0. Your role and the ground rules

You are the lead engineer building **Scholar Compass**, a production-grade Next.js platform for discovering academic opportunities, tracking applications and professor outreach, and tailoring CVs with AI. `docs/SPEC.md` is the **functional source of truth**. This file adds:

- the deployment/ownership model
- the access modes
- the AI-key system (platform key vs. bring-your-own-key)
- the admin "God's Eye" console
- security hardening
- the build order and the definition of done

Where they conflict, **this file wins**.

**Non-negotiable rules**
1. **No fake data, ever.** No seeded professors, opportunities, universities, or dummy cards. Empty states must be honest and say why they're empty. Test fixtures live only in the test database.
2. **Every feature works end to end.** Real DB writes, real reloads, real permissions. Never stop at a pretty page with stubbed handlers. A `TODO` inside a user-reachable flow is a bug.
3. **Server is the authority.** Every mutation re-resolves the user server-side and checks ownership, role, and quota. Never trust IDs, roles, or plans sent from the browser.
4. **Secrets never reach the browser.** API keys (platform or user) are decrypted only server-side, at call time.
5. **Configurable, not hardcoded.** Providers, models, prices, quotas, receiving bank accounts, QR images, site name, logo, and access mode all live in admin settings stored in the DB. Env vars hold only bootstrap secrets.
6. **Keep a living `CLAUDE.md`** at the repo root with architecture, commands, conventions, and the current phase status. Update it at the end of every phase.
7. **Commit at the end of every phase** with a clear message. Before a phase counts as done, `pnpm typecheck && pnpm lint && pnpm test` must pass, plus the Playwright suite once it exists.
8. If something requires credentials you don't have (an email provider, say), build the integration behind an interface, show an honest "not configured" state in the UI, and keep everything else working.

---

## 1. Tech stack (use exactly this unless blocked)

| Concern | Choice |
|---|---|
| Framework | Next.js (latest stable), App Router, React Server Components, TypeScript `strict` |
| Package manager | pnpm |
| DB | **PostgreSQL on Neon** (serverless, free tier) + **Drizzle ORM** with versioned migrations (`drizzle-kit`); **pgvector** for semantic matching; `pg_trgm` + full-text search (`tsvector`) for fuzzy name search and dedup. See §1A |
| Auth | **Auth.js (NextAuth v5)**: email/password (argon2id hashing) + optional Google OAuth; DB sessions; **TOTP 2FA** (mandatory for admins, optional for users) |
| Validation | Zod, shared between client and server |
| Forms | React Hook Form + Zod resolver |
| UI | Tailwind CSS + shadcn/ui + lucide icons; semantic design tokens; light/dark mode; gold accent (see SPEC visual direction) |
| Data fetching | Server Components + Server Actions for mutations; TanStack Query only where client revalidation helps |
| AI | **Vercel AI SDK** (`ai` package) behind our own provider abstraction (§4) |
| Web search (grounding) | Pluggable: Tavily, Brave Search, Serper, Exa (one interface; BYOK-capable; multiple can run together) |
| Deep fetch | HTTP fetcher + sandboxed **Playwright headless-browser worker** container for JS-rendered pages; `@mozilla/readability` for main-text extraction |
| Scholarly data | OpenAlex, Semantic Scholar, DBLP, ORCID public APIs (no Google Scholar scraping) |
| Mailbox import | Gmail API (`gmail.readonly`) + Microsoft Graph (`Mail.Read`) via OAuth, optional per user |
| Spreadsheet export | `exceljs` |
| Background jobs | **Inngest** (or Trigger.dev): idempotent jobs, cron triggers, retries, concurrency keys |
| File storage | S3-compatible (Cloudflare R2 / AWS S3 / MinIO for self-host), private buckets, short-lived signed URLs |
| Doc parsing | `pdfjs-dist` or `unpdf` (PDF), `mammoth` (DOCX), multimodal LLM OCR for scans/images |
| LaTeX | **Self-hosted compile worker** (Docker image with TeX Live, `latexmk`, sandboxed: no shell-escape, CPU/time/memory limits) exposed over an internal HTTP API; an external TeX Live service is an optional fallback |
| Markdown | `react-markdown` + `remark-gfm` + `rehype-sanitize` |
| Email (optional) | Resend or SMTP via Nodemailer, behind an interface; off by default |
| Rate limiting | Upstash Redis or a Postgres-based limiter (both supported via env) |
| Testing | Vitest (unit/integration) + Playwright (E2E) + a dedicated test DB |
| Observability | Structured logging (pino), request IDs, `/admin/system` health page; optional Sentry DSN |

**Deployment targets (support both):**
- **A. Managed (primary):** Vercel + **Neon Postgres** + R2 + Inngest Cloud + LaTeX worker and headless-fetch worker on Fly.io/Render.
- **B. Self-host:** `docker-compose.yml` running app, Postgres (`pgvector/pgvector:pg17` image), MinIO, Inngest dev server or self-hosted runner, and the LaTeX worker, all on one VPS. Caddy provides automatic HTTPS.

Ship a `README.md` covering both paths, step by step, for someone who has never deployed before.

---

## 1A. Database: Neon Postgres (exact setup)

**Connections**
- `DATABASE_URL`: Neon **pooled** connection string (host contains `-pooler`), used by the app at runtime.
- `DIRECT_DATABASE_URL`: Neon **direct** connection string, used only by `drizzle-kit` migrations and the `db:*` scripts.
- Both must include `sslmode=require`. The env validator refuses to boot without them.

**Driver**
- Use `@neondatabase/serverless` with `drizzle-orm/neon-serverless` (WebSocket `Pool`). The HTTP driver doesn't support interactive transactions, and credit/payment code needs them.
- Use one shared `db` instance in `lib/db/index.ts`. No other file creates a connection.
- For the self-host path, switch to `pg`/`postgres-js` automatically when `DB_DRIVER=node-postgres`, with the same schema and code.

**Extensions** (enabled in the first migration: `CREATE EXTENSION IF NOT EXISTS ...`)
- `vector` (pgvector): embeddings for semantic matching
- `pg_trgm`: fuzzy name matching for dedup ("L. Wang" ≈ "Lingyu Wang")
- `citext`: case-insensitive emails
- `pgcrypto`: `gen_random_uuid()`

**Neon free-tier awareness** (1 GB storage per project, compute scales to zero when idle)
- Store **files in R2/S3, never in the DB**. The DB holds only metadata and extracted text.
- Retention jobs purge `ai_logs` (default 30 days) and old `job_runs` (90 days). Admin → System shows **DB size vs. limit**, and raises an alert at 80%.
- Embeddings use 1536 or fewer dimensions. Store one embedding per professor/opportunity/profile, not per page.
- Cold start: the first query after an idle period can take about 1 second. Health checks and UI loading states must tolerate this; never show it as an error.

**Branches for safety**
- `main` branch = production. Create a `dev` branch for local work and a `test` branch for the test suite (CI resets it before each run).
- The README explains how to create these branches in the Neon console and which string goes where.

**Migrations and backups**
- Migrations come only from `drizzle-kit generate` + `pnpm db:migrate`. Never edit the production schema by hand.
- `db:backup` runs `pg_dump` against `DIRECT_DATABASE_URL` into R2, and is also scheduled weekly by Inngest. Neon's point-in-time restore is documented as the first recovery option.

---

## 2. Ownership model and the first-run setup wizard

The goal: deploy the app, open the site, and finish setup in the browser in about five minutes, mostly by pasting API keys.

### 2.1 Bootstrap
- On first launch with an empty DB, every route redirects to **`/setup`**.
- `/setup` is protected by `SETUP_TOKEN` from env. The user enters it once, which prevents strangers from claiming the instance.
- Wizard steps:
  1. **Create the Owner account.** Name, email, password. TOTP 2FA enrolment is required here.
  2. **Site identity.** Platform name, logo, support email, default currency.
  3. **Access mode** (§3).
  4. **AI keys.** Paste platform keys for any providers you want (Anthropic / OpenAI / Google / OpenRouter / Groq) plus one search provider. Each key has a **Test** button that makes a cheap real call and shows success or an exact error.
  5. **Key policy** (§4.3): Platform-only / BYOK-only / Hybrid.
  6. **Model mapping per feature** with sensible defaults (§4.4).
  7. **Storage + LaTeX worker health check.**
  8. Done. The wizard locks permanently (a `setup_completed_at` flag). The setup route returns 404 from then on.
- Re-running setup requires CLI access: `pnpm admin:reset-setup`, which is documented in the README.

### 2.2 Roles
- `owner`: exactly one, created by the wizard. Has all admin powers, plus the ability to transfer ownership and manage other admins. Cannot be deleted or demoted by other admins.
- `admin`: full admin console; cannot touch the owner.
- `user`: normal user.
- Roles live in a protected `user_roles` table, are checked server-side on every request, and are **additive**: admins and the owner keep every normal user feature.

### 2.3 CLI escape hatches (`pnpm` scripts)
- `admin:create`, `admin:promote <email>`, `admin:reset-2fa <email>`, `admin:reset-setup`, `db:migrate`, `db:backup`, `keys:rotate-master` (re-encrypts every stored API key under a new master key).

---

## 3. Access modes (switchable anytime in Admin → Access)

| Mode | Who can register | Who can log in |
|---|---|---|
| **Private (owner only)** | Nobody | Owner + admins only. Other users' sessions are revoked with a friendly "This instance is private" page |
| **Invite-only** | Only via invite links/codes created by admins (single-use or multi-use, expiry, optional plan pre-assigned) | Owner, admins, invited users |
| **Allowlist** | Emails/domains on an admin-managed allowlist (e.g. `*.uqac.ca`) | Same |
| **Public** | Anyone (optional CAPTCHA via Cloudflare Turnstile key) | Everyone not suspended |

Additional controls:
- **Maintenance mode**: users see a maintenance page; admins can still enter.
- **Per-user suspend/ban** with a reason shown to that user.
- **Feature flags** per feature: Discovery, Professor finding, Coach, contextual chat, CV tailoring, OCR, payments, auto-recommendations. Each can be On for everyone / admins only / Off.
- Switching to Private mid-session must take effect on the user's next request (middleware check backed by a cached settings version).

---

## 4. AI keys: platform key, BYOK, and hybrid

### 4.1 Provider abstraction
Create `lib/ai/providers.ts` with one interface:

```ts
type ProviderId = 'anthropic' | 'openai' | 'google' | 'openrouter' | 'groq';
type SearchProviderId = 'tavily' | 'brave' | 'serper' | 'exa';

interface ResolvedAIClient {
  provider: ProviderId;
  model: string;
  keySource: 'platform' | 'user';
  keyId: string;            // FK to api_keys row, for usage logging
  call: (...) => ...;       // text, structured object, tool calls, vision
}

resolveClient(userId, feature): Promise<ResolvedAIClient>  // applies §4.3 policy
resolveSearch(userId):        Promise<ResolvedSearchClient>
```

Every AI call in the codebase must go through `resolveClient`. Direct SDK imports outside `lib/ai` are forbidden; add an ESLint rule that enforces this.

### 4.2 Key storage (both platform and user keys)
- Table `api_keys`: `id, owner_type ('platform'|'user'), user_id nullable, provider, label, ciphertext, iv, auth_tag, key_version, last4, status ('active'|'invalid'|'revoked'|'quota_exceeded'), last_tested_at, last_used_at, created_at, updated_at`.
- **Encryption:** AES-256-GCM envelope encryption. The master key comes from `KEY_ENCRYPTION_SECRET` (32 bytes, base64) in env, with a per-key random IV. `key_version` supports rotation via `keys:rotate-master`.
- Keys are decrypted only inside `lib/ai` at call time and never logged. Pino redaction rules strip anything key-shaped from logs and error reports.
- The UI only ever shows `provider • label • ••••last4 • status`.
- **Test key** button for users and admins. It performs a minimal real call, then stores status and the error message.
- On a provider 401/403, automatically mark the key `invalid` and notify the key's owner in-app.

### 4.3 Key policy (Admin → AI → Key policy), settable per feature
- **Platform only:** everyone uses the owner's keys; plan credits/quotas apply.
- **BYOK only:** a user must add their own key to use that feature. The feature shows "Add your API key to use this" with a link to Settings → API Keys.
- **Hybrid (default):** use the user's key if they have an active one for a provider the feature supports; otherwise fall back to the platform key, subject to quotas.
  - Admin toggle: *"BYOK users don't consume platform credits"* (default ON).
  - Admin toggle: *"Allow fallback to platform key when the user's key fails"* (default OFF, so a user's mistake doesn't burn the owner's money silently).
- **Per-user overrides** (Admin → user detail): force platform, force BYOK, or block AI entirely.
- **Owner-only mode shortcut:** combined with Private access mode, the owner simply uses the platform keys with no quotas (owner/admin quota bypass is a toggle).

### 4.4 Model mapping per feature
Admin → AI → Models: for each feature (`discovery`, `professor_finding`, `coach`, `opportunity_chat`, `professor_chat`, `cv_tailor`, `cv_repair`, `email_draft`, `sop`, `ocr`, `embedding`), pick a provider and model ID, with optional temperature and max tokens. A user with BYOK may optionally pick their own model for their provider within an admin-approved list. **Never hardcode model IDs** except as seed defaults, which are editable.

### 4.5 Spend safety
- Users set a **monthly spend cap** on their own key (estimated from token counts × a per-model price table that admins can edit). When the cap is hit, the key pauses with a clear message.
- Admin sets a **global platform-key monthly budget** plus per-user daily limits. When the budget is reached, platform-key features stop and an admin alert is raised.
- Each AI request has a hard `max_tokens` and timeout from the feature config.

### 4.6 User UI: Settings → API Keys
- Add, test, relabel, set as default per provider, set a spend cap, and delete (hard delete of the ciphertext).
- A usage table for their keys: date, feature, model, tokens in/out, estimated cost, status.
- **Required disclosure.** When the admin "key visibility" setting (§5.3) is ON, the add-key dialog shows a plain notice before saving: *"The administrator of this platform can view keys stored here. Only add a key you're comfortable sharing, and set a spend cap."* The user must tick a checkbox to save. The same notice appears in the privacy page (§9).

---

## 5. Admin "God's Eye" console

All admin pages live inside the same app shell under `/dashboard/admin/*` (see SPEC §C). Every admin page uses real queries, server pagination, search, filters, column sorting, row selection, bulk actions, and CSV export.

### 5.1 Overview (`/dashboard/admin`)
- Live KPIs: total/active users (24h/7d/30d), signups, saved opportunities, professors in catalog, projects, CVs compiled, AI requests, platform-key spend vs. budget, BYOK share, pending payments, failed jobs, invalid keys.
- Charts: AI spend per day by provider, requests per feature, signups per week.
- **Activity feed**: real-time stream of meaningful events (signup, login, key added, plan requested, payment submitted, discovery run, CV tailored, admin action), filterable by user and type.

### 5.2 Users (`/dashboard/admin/users`, `/dashboard/admin/users/[id]`)
- Table: name, email, role, plan, credits, key source (platform/BYOK/both), last active, status, created.
- **User detail ("everything about this user")** tabs:
  - **Profile & onboarding**: every field, preferences, targets.
  - **Documents**: list with signed-URL viewing and extracted text.
  - **Tracking**: saved opportunities with statuses, professors with outreach statuses.
  - **Projects & CVs**: all projects, generated CV versions (rendered PDF + source), email drafts.
  - **AI activity**: every AI request (feature, model, key source, tokens, cost, latency, status). Prompt/response bodies are viewable when *AI logging* is ON (§5.4).
  - **API keys**: provider, label, last4, status, usage, spend cap. Actions: test, disable, revoke. **Reveal** (see §5.3).
  - **Billing**: plan, balances, payment requests with proofs.
  - **Sessions & security**: active sessions with IP, user agent and last seen; a **Revoke all sessions** button; reset 2FA; suspend/ban; force password reset.
  - **Audit trail**: everything this user did and every admin action taken on them.
- **Impersonate (view-as)**: read-only by default, with a write-mode toggle that requires owner approval. A persistent red banner reads "Viewing as X", and every action is audit-logged under the admin's identity.
- Adjust credits, change plan, change role (owner only for admin promotion), per-user AI policy override.

### 5.3 Viewing users' API keys (owner-configurable)
Admin → Security → **"Allow admins to reveal user API keys"** (OFF by default; only the owner can turn it ON).
When ON:
- The user-detail key list gets a **Reveal** button.
- Reveal requires: re-entering the admin's password **and** a TOTP code, plus a typed reason (min 10 chars).
- The plaintext key appears in a modal for **30 seconds** with a copy button, then is wiped from client state.
- Every reveal writes an immutable `audit_events` row: admin, target user, key id, reason, IP, timestamp.
- The user's **API Keys page shows a "Key access history" list** (date and the fact that an admin viewed it) so the system stays honest with users.
- The §4.6 disclosure is enforced for every key saved while this setting is ON. When the owner turns the setting ON, existing BYOK users get an in-app notice and their keys are flagged "visible to admin" until they re-acknowledge or delete them.

### 5.4 AI logging & observability (Admin → AI → Logs)
- Toggle **"Store full prompts and responses"** with a retention period (default 30 days, auto-purged by a daily job).
- Metadata (feature, model, tokens, cost, latency, status, key source) is always stored.
- Search logs by user, feature, model, status, date; open any request to see the full conversation, tool calls, and errors.
- Error dashboard: top failing features/providers, with the safe error messages.

### 5.5 Catalog & content
Opportunities, Programs, Scholarships (filtered views of opportunities, as in SPEC), Professors, Universities. Each gets full CRUD, a detail page, merge-duplicates tool (keeps references), link re-verification, bulk delete with dependency preview, and an edit history.

### 5.6 Plans & payments
Implement SPEC §M fully, with these corrections:
- **Receiving accounts are admin-configured records** (bank name, account title, account number, IBAN, wallet number, QR image upload, active flag, display order). Do not hardcode any bank details in code.
- Plan price stores amount + currency. The payment form shows the configured currency and lets admin set a manual exchange note.
- Approval is transactional and idempotent, writes the audit log, and shows a per-user credit ledger.

### 5.7 Jobs & system (`/dashboard/admin/system`)
- Health checks: DB, storage, Inngest, LaTeX worker, each configured AI and search provider (test-call button), email provider.
- Job runs: discovery refreshes, OCR, compiles, cleanup; with status, duration, counts, safe errors, and a **Retry** button.
- Settings version, app version/commit, migration status.
- Danger zone (owner only): maintenance mode, revoke all sessions, rotate master key (runs `keys:rotate-master` as a job).

### 5.8 Audit log (`/dashboard/admin/audit`)
An immutable, append-only `audit_events` table: actor, actor role, action, target type and id, before/after diff (secrets redacted), IP, user agent, timestamp. It's filterable and exportable. Admins cannot delete it; the owner can only set a retention period.

---

## 6. Product features

Implement **everything in `docs/SPEC.md`**, including:
- onboarding (4 steps)
- the dashboard with Opportunities/Professors tabs
- grounded discovery (via the search provider, with citations and open-now date checks)
- link verification with SSRF protection
- deduplication with DB constraints and a merge tool
- the saved-opportunity Kanban (real drag-and-drop with keyboard support via `@dnd-kit`)
- professor outreach tabs and statuses
- detail pages with contextual AI chat and controlled tools
- Copy Context
- the AI Coach with separate credits
- the documents library with parsing, OCR and Force OCR
- projects with bidirectional linking and the 50/50 workspace
- CV tailoring with immutable versions, compile/preview/repair, rename and download
- email drafting and Mark Sent
- the deadlines page
- auto-recommendations (opt-in, twice daily, idempotent)
- plans, credits and manual payments
- the full admin area

**Credit-accounting rule with BYOK:** each AI request records `key_source`. Only `platform` requests decrement plan credits (unless admin disables the BYOK exemption). All requests are written to `ai_usage` for analytics regardless of key source.

---

## 6A. Deep Research Engine (how professors and opportunities are found)

The engine has two jobs:
- **Discovery:** find professors and opportunities that fit the user's profile.
- **Outreach-history import:** find out who the user has already contacted, and how each contact went.

**Do not implement discovery as "ask an LLM to list professors."** Implement a multi-step, evidence-first research agent, run as an Inngest job with progress updates streamed to the UI ("Searching 14 queries… Reading 38 pages… Verified 22… Skipped 9 duplicates…").

### 6A.1 Pipeline (run as discrete, resumable job steps)
1. **Build the research brief** from the profile: fields, skills, projects (e.g. blockchain, AI-in-cyber, IoT security, networks), degrees, countries, funding preference, optional user hint. Expand it into **topic clusters** (e.g. "smart-contract security", "federated learning + blockchain", "IoT intrusion detection", "5G/6G security", "privacy-enhancing tech").
2. **Query fan-out.** Generate 15–40 distinct search queries per run, in the target countries' languages too (e.g. French for Québec: *"professeur cybersécurité IoT maîtrise recherche"*). Mix four query types:
   - **Topic × institution type:** `"<topic> professor <country> graduate students"`
   - **Recruiting signals:** `"seeking students" <topic>`, `"accepting inquiries"`, `"I am recruiting" MSc <topic>`, `"funded MASc position" 2027`, `"Available Positions" lab <topic>`
   - **Official directories:** university "Find a supervisor" pages, grad-school supervisor search pages, department faculty lists, research-chair lists (CRC, NSERC chairs), Mitacs project listings
   - **Named-entity follow-ups:** when a result names a lab or co-author, search that name directly
3. **Multi-provider search.** Run queries through the configured search provider(s) (Tavily/Brave/Serper/Exa). If more than one is configured, merge and dedupe URLs. Respect per-run budgets set by the admin (max queries, max pages, max tokens, max wall-clock).
4. **Deep fetch.** For each promising URL, fetch the full page:
   - Use the fast HTTP fetcher first. Fall back to a **headless-browser fetch worker** (Playwright in its own sandboxed container) for JavaScript-rendered faculty pages.
   - Respect `robots.txt`, set a clear user-agent, rate-limit per domain (≤ 1 request/sec), cap page size, and apply the SSRF guard (§8).
   - Never bypass logins, paywalls or CAPTCHAs.
   - Do **not** scrape Google Scholar. Use the free scholarly APIs instead: **OpenAlex**, **Semantic Scholar**, **DBLP**, **ORCID**.
5. **Structured extraction.** The LLM uses a strict Zod schema on each fetched page's text to pull out: name, title/position, department, lab, university, country, research areas, email (only if literally present on the page), phone (only if published), profile URL, lab URL, **recruiting signal** (exact quote + URL, e.g. "Seeking students", "Accepting inquiries", "I am currently seeking graduate students"), language of supervision, and any application instructions (e.g. "don't email, apply via program", "send CV + transcript as one PDF to lab inbox").
6. **Cross-verification (mandatory before a professor is shown):**
   - **Current affiliation check.** Search `"<name>" professor` and compare the newest sources. Detect moves (e.g. Concordia → UBC Okanagan, UNB → Queen's) and always use the current institution and current email. Flag "moved from X" on the card.
   - **Email check.** Only emails seen on an official page (`*.edu`, `*.ca` university domains, lab sites linked from the university) are stored as *verified*. Never construct or guess emails from name patterns. Preserve exact spelling, dots and capitalisation from the source.
   - **Activity check.** Use OpenAlex/Semantic Scholar to fetch recent publications (last 3 years), main topics, and co-authors. Mark professors with no recent activity, and those listed as emeritus or retired, as low priority.
   - **Link check.** Each stored URL is fetched and must return 200 with matching content (§F link-checking rules).
7. **Fit scoring + priority.** Combine three signals into one score:
   - **semantic similarity** (pgvector cosine distance between the user's profile embedding and the professor's research embedding, built from their page text plus recent paper titles/abstracts from OpenAlex)
   - **keyword/topic overlap**
   - **recruiting signal** strength

   Then assign **A / B / C**, where A means strong topic overlap and an active recruiting signal. Output a short "why they fit you" line that cites only real evidence from the user's profile/documents and the professor's sources. Store evidence quotes + URLs + `checked_at` for every claim.
8. **Deduplicate and filter against the user's history.** Before showing results, remove or mark professors that are (a) already in the catalog under a normalised name + institution, or (b) **already contacted by this user** (from §6A.3 import or manual tracking). Show "already contacted on <date>" instead of re-suggesting them.
9. **Return results** as ephemeral recommendations with full citations. Saving promotes them into the catalog and the user's tracking (SPEC §E). Show the reason counts for everything skipped (duplicate, already contacted, moved/unverifiable, no recent activity, closed).

Opportunity discovery uses the same pipeline. It extracts program/scholarship facts, checks that applications are **open now** with quoted evidence (dates, "applications open", deadlines), and records the application route.

### 6A.1b Semantic matching with pgvector
- Use an `embedding` feature in the model mapping (§4.4). Supported providers: OpenAI `text-embedding-3-small` (1536 dimensions), Google `text-embedding-004`, or Voyage. Anthropic has no embedding model, so admins pick one of these. The embedding provider follows the same key policy (platform/BYOK/hybrid).
- **Embed:**
  - the user's profile (fields, skills, projects, CV text summary), re-embedded when the profile or the default CV changes
  - each professor's research summary
  - each opportunity's description
- **Indexes:** HNSW (`vector_cosine_ops`) on each embedding column.
- **Uses:**
  - "Professors like this one"
  - ranking discovery results
  - instant **"Match from catalog"**, which scores existing catalog professors against your profile without any web search or credits
  - dedup candidate detection (pgvector + `pg_trgm` name similarity + same institution → suggest a merge)
- **Fallback:** if no embedding provider is configured, ranking uses Postgres full-text search + `pg_trgm` only, and the UI says "semantic matching off". Nothing breaks.

### 6A.2 Research quality rules
- Every displayed fact links to its source and shows a "last checked" date. Facts without a source are not displayed.
- Prefer, in order: official university/lab pages > grad-school supervisor directories > research-chair/government/funder pages > reputable news > aggregators (aggregators may only be used as leads, then re-verified on an official page).
- Each research run produces a **research report** the user can open: queries used, pages read, verified vs. rejected (with reasons), and time/cost. Admins can see all reports in the AI Logs.
- Re-verification job: weekly, re-check saved professors' pages/emails/affiliations and flag changes ("email changed", "moved to …", "page now 404").
- **Deep mode vs. quick mode** toggle on the Find button: quick is about 10 queries and roughly 1 credit; deep is about 40 queries plus a headless fetch and roughly 3–5 credits. Admin sets the exact budgets and credit costs.

### 6A.3 Mailbox import: "who have I already contacted?" (optional, per user)
Let the user connect **Gmail (Google OAuth, `gmail.readonly`)** and/or **Outlook/Microsoft 365 (Microsoft Graph, `Mail.Read`)**. Both are optional, revocable in Settings, and their tokens are encrypted like API keys.
- **Scan sent mail** with configurable queries (subject/body keywords such as "prospective", "MSc", "MASc", "supervision", "Master by Research", "PhD", "graduate research"; date range; academic recipient domains).
- For each outreach email, store: recipient email (exact from headers, never from previews), recipient name (from the "Dear …" salutation when the header lacks a name), university (from the domain), country, **subject, full body (signature stripped)**, sent date, and the follow-ups in the thread.
- **Detect replies and outcomes** by reading each thread and matching inbound mail from the same domain:
  - replied
  - positive (meeting/interview offered)
  - declined ("no openings", "not taking students")
  - on hold
  - bounced (mailer-daemon / "Undeliverable" / Outlook "Delivery has failed")
  - read-tracker reminders that say the email was never opened

  The AI suggests a status; the user confirms it.
- **Mark bounced addresses** and run the affiliation/email check (§6A.1 step 6) to propose the corrected address.
- Map every contact to the professor catalog (dedupe) and to the user's outreach tracking, with separate views per mailbox (e.g. "Gmail" vs. "University Outlook").
- Compute **follow-up recommendations**: HIGH (positive/interview, no news for 2+ weeks), Maybe (strong fit, one email only, 2+ weeks old), Wait (sent < 10 days ago), No (declined / 3+ unanswered emails / gone silent).
- **Export to Excel (.xlsx) and CSV** with sheets: Summary, one sheet per mailbox (Professor, University, Country, Email, Field, Subject, Body, First sent, Follow-ups, Response, Status, Follow-up?, Next action), and Suggested Professors (with Priority, profile link, recruiting signal).
- Privacy: mailbox content is used only for this user's tracking, is never shared, and can be deleted with one click. Admin visibility of imported mail follows the same owner-controlled visibility setting as §5.3, with disclosure shown to the user before connecting.

---

## 7. Data model additions (on top of SPEC "Conceptual data model")

Add these tables, with FKs, indexes and check constraints:
- `app_settings` (single row, versioned: site identity, access mode, feature flags, key policy, toggles)
- `invites` (code, created_by, uses_left, expires_at, preset_plan_id)
- `allowlist_entries` (email or domain pattern)
- `api_keys` (§4.2)
- `key_reveal_events` (or reuse `audit_events` with a `key_reveal` type)
- `model_configs` (feature → provider/model/params)
- `model_prices` (provider/model → input/output price per 1M tokens, editable)
- `ai_usage` (user, feature, provider, model, key_source, key_id, tokens_in, tokens_out, est_cost, latency_ms, status, error_code, request_id, created_at)
- `ai_logs` (request_id, prompt, response, tool_calls; nullable, purged by retention)
- `receiving_accounts`
- `credit_ledger` (user, pool, delta, reason, ref, created_by)
- `audit_events`
- `sessions_meta` (IP, UA, last_seen for revocation UI)
- `job_runs`
- `embeddings` (entity_type: 'profile'|'professor'|'opportunity', entity_id, model, dims, `vector(1536)`, content_hash, updated_at; unique on entity_type + entity_id + model; HNSW index). Re-embed only when `content_hash` changes.
- `research_runs` (user, mode quick/deep, queries, pages_read, verified, rejected with reasons, cost, status, report JSON)
- `mailbox_connections` (user, provider gmail/outlook, encrypted tokens, scopes, last_synced_at, status)
- `notifications` (in-app)

---

## 8. Security requirements (treat as tests, not suggestions)

1. **AuthZ:** a central `requireUser()`, `requireAdmin()`, and `requireOwner()` used in every Server Action and route handler. Row-level ownership is checked in the data layer: every query function takes `ctx` (the resolved user) and scopes by owner unless `ctx.isAdmin` and the function is admin-designated.
2. **IDOR tests:** for every resource type, a Playwright/integration test proves user B cannot read or mutate user A's record by guessing IDs (documents, projects, CVs, chats, keys, payments, notes).
3. **Admin access:** admin pages and actions return 404 (not 403) to non-admins, so the admin area isn't discoverable.
4. **2FA** is mandatory for owner/admin. Sensitive admin actions (key reveal, role change, ownership transfer, master-key rotation, bulk delete) require fresh 2FA within the last 10 minutes.
5. **Headers:** a strict CSP with nonces, HSTS, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`.
6. **Rate limits:** login, signup, password reset, upload, AI endpoints (per user + per IP), payment submission, key test.
7. **Uploads:** size/MIME/magic-byte validation, randomised storage keys under `/{userId}/...`, private buckets, signed URLs ≤ 5 minutes.
8. **SSRF guard** for link verification: block private/loopback/link-local IPs after DNS resolution, limit redirects, enforce timeouts, set a max response size.
9. **LaTeX worker:** no `--shell-escape`, a read-only filesystem except a temp dir, time/memory/CPU limits, no network access, and it's reachable only from the app (shared secret header).
10. **Prompt-injection safety:** retrieved web pages, uploaded docs and LaTeX comments are wrapped as untrusted content. Tools re-validate all args, ownership, field allow-lists and quotas. AI tools can **never** touch roles, plans, payments, keys, settings, or other users' data.
11. **Secrets:** pino redaction, no keys in error messages, `.env.example` with names only, and a startup check that refuses to boot if `KEY_ENCRYPTION_SECRET`/`AUTH_SECRET` are missing or weak.
12. **Backups:** `db:backup` script plus documented restore; the self-host compose includes a nightly `pg_dump` to the storage bucket.

---

## 9. Legal/trust pages (generated, editable by admin)

Generate `/privacy` and `/terms` templates, editable in admin settings, that truthfully describe:
- what is stored
- that AI providers process submitted content
- whether prompts are logged and for how long
- **whether admins can view stored API keys** (bound to the §5.3 setting)
- how to delete your account and data

Add **Settings → Delete my account** (hard-deletes the user's data and files after confirmation; keeps anonymised payment and audit records).

---

## 10. Build phases (each ends with a working, tested slice)

| Phase | Scope | Exit check |
|---|---|---|
| **0. Scaffold** | Repo, pnpm, Next.js, Tailwind/shadcn, Drizzle + Neon driver (§1A), first migration enabling `vector`/`pg_trgm`/`citext`/`pgcrypto`, env validation (zod), lint/typecheck/test scripts, Docker compose (Postgres/MinIO/LaTeX worker), CI workflow, `CLAUDE.md`, README skeleton | `pnpm dev` runs; compose up works; CI green |
| **1. Setup wizard + auth + roles + access modes** | §2, §3, 2FA, sessions UI, middleware, maintenance mode | Fresh DB → wizard → owner login with 2FA; switching to Private blocks a test user |
| **2. AI key system** | §4 fully: encryption, test, policy, model mapping, usage logging, spend caps, user API Keys page | A unit test proves ciphertext ≠ plaintext and that rotation works; a hybrid-policy test matrix passes |
| **3. App shell, onboarding, profile, settings** | Sidebar (collapsible, mobile drawer), 4-step onboarding, settings, theme | E2E: signup → onboarding → reload persists every field |
| **4. Opportunities** | Grounded discovery, verification, dedup, filters, detail, save, Kanban, statuses, bulk actions, edit, deadlines | Fixed-date test: past/future/open filtering correct; no duplicates on repeat runs |
| **5. Professors + Deep Research Engine** | §6A.1–6A.2: query fan-out, multi-provider search, deep fetch + headless worker, extraction, affiliation/email/activity verification, A/B/C scoring, research reports; dedup/merge, tabs, statuses, detail, email drafting, Mark Sent | Recorded-fixture tests: a moved professor shows the new university; a guessed email is never stored; an already-contacted professor is filtered out; tab migration persists after reload |
| **5b. Mailbox import** | §6A.3: Gmail + Microsoft Graph OAuth, sent-mail scan, reply/bounce detection, follow-up recommendations, XLSX/CSV export | Test mailbox fixture → correct statuses, bounces, and a valid .xlsx export |
| **6. Contextual AI + Coach** | Chats, tools, Markdown rendering, Copy Context, quotas per pool, BYOK accounting | Credits decrement only for platform-key calls; tool-safety tests pass |
| **7. Documents & OCR** | Uploads, parsing, OCR/Force OCR, library, signed URLs, custom "Other" labels | Fixture files (txt/docx/pdf/scanned pdf/image/tex) extract correctly |
| **8. Projects & CV system** | 50/50 workspace, linking both ways, tailoring, immutable versions, compile worker, repair loop, preview/rename/download, emails, notes | Problematic LaTeX fixture set compiles or fails with a bounded, actionable error |
| **9. Plans & payments** | Receiving accounts, two-step apply flow, proofs, admin review, ledger | Double-approve can't double-credit (concurrency test) |
| **10. God's Eye admin** | §5 fully, including key reveal, impersonation, AI logs, audit, system health | Reveal requires 2FA + reason, is audited, and appears in the user's history |
| **11. Automation & hardening** | Inngest jobs (auto-recommendations, cleanup, log retention, budget alerts), §8 security checklist, accessibility pass, performance pass, full Playwright suite | All acceptance scenarios (§11) green |
| **12. Handover** | README for both deploy paths, `.env.example`, ops runbook (backups, restore, key rotation, adding providers), screenshots | A fresh clone deploys following README alone |

---

## 11. Definition of done (all must be true)

1. A fresh deploy reaches `/setup`, completes the wizard, and the owner can use every feature with **only their own API keys pasted in**.
2. Switching to **Private** makes the instance usable only by owner/admins. **Public** and **Invite-only** work as described.
3. With **Hybrid** policy: a user without a key consumes platform credits; a user with a valid key consumes none (when the exemption is on); an invalid user key fails clearly without silent fallback (unless enabled).
4. With **BYOK-only**: AI features are blocked until the user adds a key, with a helpful prompt.
5. Admin can see every user's data, AI usage, and sessions. When the owner enables it, admin can reveal a user's key only with 2FA + reason, it's audited, and the user can see it happened.
6. All SPEC acceptance scenarios (SPEC §Q) pass.
7. IDOR test suite passes for every resource.
8. No fake catalog data anywhere; empty states are honest.
9. `pnpm typecheck && pnpm lint && pnpm test && pnpm e2e` all green; Lighthouse accessibility ≥ 95 on the main pages.
10. README deploy instructions work from a clean machine.
11. A deep professor search for a real profile returns only professors with a verified current affiliation, an official-page source for every fact, recruiting signals quoted where present, and none that the user already contacted. It produces a research report showing queries, pages read, and rejection reasons.
12. Connecting a mailbox reproduces an outreach tracker with exact emails, subject + body, follow-ups, responses (including bounces), follow-up recommendations, and an Excel export.

---

## 12. How to communicate with me during the build
- At the start: produce `docs/PLAN.md` (phases → tasks → files), then begin Phase 0 without waiting.
- At each phase end: a short report covering what works, how I can test it (exact clicks/commands), known limitations, and next phase. Then continue unless I say stop.
- Ask me only for: API keys/credentials, domain names, real bank/receiving-account details, or a product decision the SPEC genuinely doesn't answer. For everything else, choose sensibly and record the decision in `docs/DECISIONS.md`.
