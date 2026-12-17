# Decisions

Routine technical choices made during the build, with reasons. Newest last.

## Phase 0

1. **Next.js 16.5 with Cache Components and Partial Prefetching on.** These are the defaults `create-next-app` now
   generates and the direction of the next major. Consequences: request-time reads (session, DB) must sit behind
   `<Suspense>` or call `connection()`. Route segment `runtime`/`dynamic` exports are not used. Middleware is
   called `proxy.ts` in this version.
2. **No `src/` directory.** BP refers to `lib/db/index.ts` and `lib/ai/providers.ts` at the root.
3. **Env validation enforces `sslmode=require` only when `DB_DRIVER=neon`.** Self-hosted Postgres inside the
   compose network has no TLS. `DIRECT_DATABASE_URL` is required for Neon and optional for `node-postgres`
   (migrations then fall back to `DATABASE_URL`).
4. **`SETUP_TOKEN` is validated at boot** (≥ 16 chars, not weak) because Phase 1 needs it and a missing token
   would leave `/setup` unclaimable.
5. **Weak-secret heuristic.** Rejects placeholders, repeated characters, and secrets with fewer than 10 distinct
   characters. `KEY_ENCRYPTION_SECRET` must decode to exactly 32 bytes.
6. **Env is validated in `instrumentation.ts` (server start), not at build.** `next build` runs without production
   secrets; the server process exits with a clear list of problems and never prints values.
7. **One `db` export behind a lazy Proxy.** Importing `@/lib/db` never connects at build time. The Neon instance
   is typed as `NodePgDatabase` so both drivers share one type; the query API is identical.
8. **Migrations run through our own `scripts/db/migrate.ts`** (drizzle-orm migrator over `pg`), not
   `drizzle-kit migrate`. Same SQL files, but the script also runs inside the slim self-host `migrator` image and
   in CI. Schema changes still come only from `drizzle-kit generate`.
9. **ESLint `no-restricted-imports`** forbids AI SDK imports outside `lib/ai` and DB drivers outside `lib/db`
   (scripts/db and tests excepted).
10. **Secret scrubbing is pattern-based as well as field-based** and runs in pino's `formatters.log` and
    `hooks.logMethod`, so a key passed anywhere into a log call is masked.
11. **Health endpoint is public but coarse.** It reports `ok`/`degraded` and DB latency only. Detailed health
    (storage, worker, providers) lives in the admin System page (Phase 10). The DB check waits up to 10 s so a
    Neon cold start is never reported as an outage.
12. **CSP with nonces is deferred to Phase 1** (it belongs in `proxy.ts`, which Phase 1 creates). The other
    security headers ship now from `next.config.ts`.
13. **LaTeX worker is a dependency-free Node server on the TeX Live image.** Defaults to the full TeX Live scheme
    because CV templates rely on `collection-latexextra`. Sandbox: `-no-shell-escape`, `-norc`, `openin_any=p`
    and `openout_any=p` (no absolute or parent paths, which blocks `\input{/proc/self/environ}`), a scrubbed
    child environment without the worker secret, read-only root FS, tmpfs `/tmp`, memory/CPU/PID limits, all
    capabilities dropped, and an `internal` Docker network with no egress. Requests use a shared-secret header
    compared in constant time.
14. **CI uses a `pgvector/pgvector:pg17` service container** instead of a Neon `test` branch, so CI needs no
    secrets. Switching to a Neon branch only means setting `TEST_DATABASE_URL` as a repository secret.
15. **Inngest dev server and the headless fetch worker are not in compose yet.** They are added in the phases that
    first use them (Phase 4/5), so nothing in the stack is a placeholder.
16. **shadcn/ui "base-nova" style (Base UI primitives)** is what the current shadcn CLI generates. Its `cn` helper
    comes from the `cn` package published by the shadcn-ui org.
17. **TLS is pinned to `sslmode=verify-full` for the `pg` driver** (migrations, tests, self-host runtime).
    `pg` 8 already treats `require` as `verify-full`, but pg 9 will switch to libpq semantics where `require` skips
    certificate checks. `lib/db/url.ts` rewrites `require` so an upgrade can never silently weaken TLS.
18. **`DATABASE_URL_UNPOOLED` is accepted as an alias for `DIRECT_DATABASE_URL`.** The Vercel-Neon integration
    injects the direct string under that name, so Vercel deployments need no manual copying.
19. **Vitest reads only `TEST_DATABASE_URL` from `.env`**, never the app's own database URLs, so tests cannot touch
    the dev or production branch by accident.

## Phase 1

20. **Cache Components and Partial Prefetching are off** (supersedes the first half of #1). The Next docs state
    that nonce-based CSP is incompatible with partial prerendering: a prerendered shell cannot carry a
    per-request nonce. BP §8.5 requires a nonce CSP, so every page renders per request (`dynamic = "force-dynamic"`
    in the root layout). The pages are auth-gated and personal anyway, so static shells would gain little.
21. **First-party auth instead of Auth.js v5.** Auth.js v5 is still a beta, and its credentials provider only works
    with JWT sessions. BP requires DB sessions that can be listed and revoked. The pieces are small and audited
    building blocks:
    - passwords: argon2id via `@node-rs/argon2`, using the OWASP parameters (19 MiB, t=2, p=1)
    - sessions: rows keyed by the SHA-256 of a random 256-bit token, so a database leak cannot be replayed; 30-day
      sliding expiry
    - TOTP: `otpauth`, with a ±1 step window and replay rejection stored per user
    - Google OAuth: `arctic`, with PKCE and state cookies
    `sessions` also holds what BP calls `sessions_meta` (IP, user agent, last seen, MFA time), so there is one
    table instead of two.
22. **Session cookie** is `__Host-sc_session` in production (Secure, HttpOnly, SameSite=Lax, Path=/) and
    `sc_session` over plain-HTTP localhost.
23. **TOTP secrets and every settings secret are sealed with AES-256-GCM.** This covers the Google, Turnstile,
    Resend and SMTP secrets. The sealing context (for example `totp:<userId>`) is bound as additional
    authenticated data, so a sealed value cannot be copied to another row or field. Each value records its key
    version, which Phase 2 needs for master-key rotation.
24. **CSP keeps `style-src 'unsafe-inline'`.** Base UI positions popovers with inline `style` attributes, and nonces
    cannot cover attributes. Scripts are strictly nonce-based with `strict-dynamic`, and script injection is
    the main threat a CSP guards against.
25. **Access modes in practice.**
    - Invite-only restricts registration only. Accounts created earlier keep their access, because they were
      admitted under the rules in force at the time.
    - Allowlist mode re-checks the allowlist on every request, per the BP §3 table.
    - Private and allowlist revoke a blocked user's session the first time they hit the block page.
    - Owner and admins are never locked out by access mode or maintenance. Suspension and ban apply to everyone.
26. **Setup wizard steps 4–6** (AI keys, key policy, default model) were added in Phase 2. The wizard is
    token, owner, owner 2FA, identity, access mode, AI keys, key policy, model, and health. The step is derived from real state, so a
    refresh resumes exactly where you left off.
27. **The setup token proof is a signed one-hour cookie** scoped to `/setup`. Once setup completes, `/setup`
    returns 404 and the proxy caches the completed state. `pnpm admin:reset-setup` reopens the wizard.
28. **Audit log immutability is enforced in Postgres.** Triggers reject UPDATE, DELETE and TRUNCATE on
    `audit_events`. Retention jobs (Phase 11) and test resets delete inside a transaction after
    `SET LOCAL scholar_compass.audit_purge = 'on'`, and UPDATE is never allowed. Audit rows store actor email and
    role as text with no foreign keys, so they survive account deletion.
29. **Rate limiting uses a fixed window in Postgres by default**, with Upstash REST when `UPSTASH_REDIS_REST_*` is
    set. Login is limited per email and per IP; signup, password reset, MFA, the setup token and test emails are
    limited too.
30. **Email sits behind an interface (Resend over `fetch`, or SMTP via nodemailer)**, configured in Admin, Site.
    While nothing is configured, "forgot password" says so plainly and points to `pnpm admin:reset-password`.
    It never pretends a message was sent.
31. **Sensitive actions need fresh 2FA (within 10 minutes):** disabling 2FA, regenerating recovery codes, changing
    roles, and revoking all sessions. Server actions return `code: "fresh_mfa_required"`, and the client sends the
    user to `/two-factor/verify` and back.
32. **CLI recovery tools** connect with the app's own `db` and write audit events with actor `cli`. They are:
    `admin:create`, `admin:promote`, `admin:reset-2fa`, `admin:reset-setup`, `admin:reset-password`, and
    `db:backup` (pg_dump, gzip, then the storage bucket, or `./backups` when no bucket is set).
33. **E2E tests run a real Next server against `TEST_DATABASE_URL`** with throwaway secrets generated per run.
    The global setup migrates and wipes the database. Locally `pnpm e2e` uses `next dev`; CI sets `E2E_PROD=1`
    to serve the production build.
34. **AI calls use the Vercel AI SDK (`ai` v7 plus `@ai-sdk/*` providers and the OpenRouter provider)** behind
    `resolveClient(userId, feature)` in `lib/ai/client.ts`. ESLint blocks SDK imports outside `lib/ai`, using a
    regex rule so `@/lib/ai/*` stays importable. Features call `generateText`, `generateObject` and `embed` on
    the resolved client, which records usage for every call, including failures.
35. **Model lists are live, and only Anthropic defaults are seeded.**
    - Every text feature defaults to `claude-opus-5-5` until the admin saves a choice. Embeddings have no default
      (Anthropic has no embedding model) and need an OpenAI or Google model.
    - "Load models" fetches each provider's current list with the admin's key, so new models need no app update.
    - Prices are seeded only for the Claude 5.5 family (migration 0004). The admin adds the others.
    - Temperature is left empty by default, because Claude 5.5 models reject it.
36. **A model with no price is refused while any budget or cap is set** (`price_missing`). Otherwise spend limits
    could be bypassed by picking an unpriced model. With no limits configured, an unpriced model runs and its cost
    shows as $0 / unknown.
37. **The key policy matrix lives in `lib/ai/policy.ts` (`decideKeySource`) and is pure and unit-tested.**
    - A user's key failure never falls back to the platform unless the admin turns that on.
    - A 401/403 marks the key invalid and notifies its owner (admins, for platform keys).
    - A 402 or a quota-flavoured 429 marks it `quota_exceeded`.
    - Budgets and daily limits apply to platform-paid requests only. Owner and admins bypass per-user daily limits
      by default.
    - The budget alert goes out once per month.
38. **The credit ledger (`credit_ledger`) is deferred until SPEC defines credit pools.** Phase 2 enforces money
    limits directly from `ai_usage` costs: a platform monthly budget, a per-user daily budget and request count, and
    per-key monthly caps on user keys.
39. **Key tests are as cheap as possible.**
    - AI providers are tested with free model or key listing endpoints, including OpenRouter's `/key`.
    - Search providers have no free endpoint, so a test runs one one-result query, which can use one search credit.
    - Provider error bodies are scrubbed of the key before they are shown.
40. **Master-key rotation is driven by env.**
    - Set `KEY_ENCRYPTION_PREVIOUS="1:<old base64>"`, put the new secret in `KEY_ENCRYPTION_SECRET`, bump
      `KEY_ENCRYPTION_KEY_VERSION`, then run `pnpm keys:rotate-master`.
    - The command re-seals API keys, TOTP secrets and settings secrets, and reports counts.
    - Values sealed with an old version stay readable until rotated, so deploys are safe in either order.
41. **Admins can reveal user keys only under strict conditions** (BP §5.3).
    - Gate: an owner-only toggle (Admin, AI, Policy), off by default, which needs fresh 2FA to change.
    - Each reveal needs the admin's password, a new TOTP code (recovery codes are not accepted) and a written
      reason of at least 10 characters. It is rate-limited (10 per hour).
    - The action is only allowed where `canAdminister` permits it, so admins cannot reveal the owner's or another
      admin's keys.
    - Each reveal is audited as `key.reveal` (target is the user) before the plaintext is returned. The user is
      notified and sees it under "Key access history".
    - The browser shows the key for 30 seconds, then drops it from state.
    - Turning the toggle on notifies every user with a key and flags each key "visible to admin" until the user
      acknowledges. New keys need the disclosure checkbox while it is on.
42. **The admin console's first slice ships in Phase 2.** It covers:
    - Overview: KPIs plus a feed from `audit_events`.
    - Per-user detail: profile, AI totals and override, keys with test, disable, delete and reveal, AI activity,
      sessions, and audit trail.
    - Audit log with filters and a CSV export. The export neutralises spreadsheet formulas.
    Impersonation stays in Phase 10. Prompt bodies are stored only when "Store full prompts" is on.
43. **Notifications are in-app only for now** (bell with unread count, `/dashboard/notifications`). Email delivery
    of notifications comes with the notification preferences in a later phase.

44. **Profile list fields are typed jsonb arrays** (languages, education, test scores, skills, links, experiences,
    publications, awards), validated by the Zod schemas in `lib/profile/schemas.ts` on every write. Simple lists
    used for matching (citizenships, target countries, topics, degree types, intakes, study languages) are `text[]`
    so later phases can query them with array operators.
45. **Onboarding progress only moves forward.** `profiles.onboarding_step` is set with `greatest(current, step+1)`
    and `onboarded_at` with `coalesce`, so editing an earlier step never sends the user back or resets completion.
    Users can leave with "Finish later"; the dashboard shows a resume card.
46. **The sidebar lists only pages that exist.** Future features (opportunities, professors, documents…) appear as
    their phases land. No placeholder links. Sidebar state is a cookie so the server renders it without a flash.
47. **Account deletion is immediate** (BUILD_PROMPT §9), not the 7-day grace in SPEC draft 1 (now corrected). It
    needs the password, plus a 2FA code when enabled, and typing DELETE. The owner cannot delete their own account
    (transfer ownership first). Files under `{userId}/` are removed from storage, owned rows cascade, `ai_usage`
    keeps anonymised rows, and the `account.deleted` audit event keeps the actor email for accountability.
48. **Email change needs a confirmation link**, so it is available only when email delivery is configured. The old
    address gets a notice; confirming signs out every session. Links are single-use, expire after one hour, and
    a newer request invalidates older ones.
49. **Privacy and terms pages are generated from live settings** (key reveal, prompt logging and retention, the
    configured AI providers, storage, email, Google sign-in, Turnstile) plus operator details and extra Markdown
    from Site settings. They are templates, not legal advice.
50. **Deferred from Phase 3:** CV upload and parsing to pre-fill the profile (Phase 7, documents), ORCID/DOI import
    (Phase 5 clients), projects quick-add (Phase 8).

51. **Discovery runs in the request's `after()` callback until Inngest lands (Phase 5).** `after()` is best-effort,
    so runs write a heartbeat; a sweeper marks runs with no heartbeat for 15 minutes as failed. One active run per
    user is enforced by a partial unique index. Budgets (queries, results per query, pages read) are code constants
    for quick and deep runs; they become admin settings with the research engine.
52. **Discovery results are grounded.** An extracted fact is kept only if its supporting quote literally appears in
    the fetched page text. Deadline quotes must contain the year, and contact emails must appear on the page. A
    result with no verifiable deadline and no rolling statement is skipped as "no dates"; one whose deadlines are
    all past is skipped as "closed". Listing/aggregator sites are skipped; only official pages become records.
    Every skipped page is shown with its reason.
53. **Deduplication uses two keys:** a normalised URL key and a normalised title+institution key, each with a
    partial unique index (catalog rows that are not merged; private rows per owner). Repeat runs refresh the existing
    row and record field changes in `opportunity_history` instead of inserting. Admin merge moves saves, reports,
    personal deadlines and history to the kept record and marks the other with `merged_into` (kept, not deleted);
    an undo for merges is deferred.
54. **Outbound fetches go through `lib/net/safe-fetch.ts`.** DNS answers are checked against private, loopback,
    link-local, CGNAT, metadata and IPv4-mapped IPv6 ranges for every connection, including each redirect; only
    ports 80/443; bounded time and size; robots.txt honoured; requests to one host are throttled.
55. **Deadline storage:** deadlines are stored as instants, computed from the official local date (and time if
    given) in the institution's time zone; a date without a time ends at 23:59:59 local. "Open now",
    "closing soon" (14 days) and "closed" are computed at query time in SQL and mirrored by a pure TS function that
    the fixed-date test compares against.
56. **Calendar feed tokens are stored hashed** (SHA-256); the feed URL is shown once and can be regenerated or
    turned off. The feed lives under `/api`, which the proxy does not touch, and needs only the token.
57. **Deferred from Phase 4:** credit charging for discovery (Phase 6/9 ledger); embedding-based fit (keyword fit for
    now; Phase 5); weekly scheduled link re-checks, daily closing-soon notifications and auto-recommendations
    (Phase 11 crons); opportunity chat (Phase 6); reading PDFs linked from official pages (Phase 7).

58. **Research runs are resumable steps (Phase 5).** A run's working state lives in `research_runs.state` (jsonb),
    and `advance(runId)` does one bounded unit of work and returns `more` or `done`. With Inngest configured, a
    `research/run.requested` event drives the run with one `step.run` per unit (retries, survives restarts).
    Without it, `enqueueRun` drives the same steps in-process in `after()`, with the Phase 4 heartbeat and sweeper.
    Opportunity discovery moved to the same model.
59. **Scheduled jobs exist only with Inngest:** weekly professor re-verification (Mon 03:00 UTC), weekly saved
    opportunity link re-checks (Mon 04:00 UTC) and a stale-run sweeper (every 15 min). Without Inngest the
    sweeper still runs on page requests, and re-checks are on demand only. The admin overview shows which mode
    is active.
60. **Embeddings are stored zero-padded to 1536 dimensions** in one `embeddings` table (HNSW, cosine). Padding
    with zeros keeps cosine similarity exact, so any model up to 1536 dimensions fits one column. Vectors are only
    compared within the same model (the row stores it), and are re-made when the text's hash changes. With no
    embedding model configured, matching falls back to topic overlap and the UI says so.
61. **Affiliation rule: the newest official source wins.** A professor is shown only if an official page of the
    university (host matches the university) says they currently work there. A move is accepted only when an
    official page at the new university confirms it; scholarly records alone (OpenAlex/ORCID) can raise a "may
    have moved" flag but never move a record. Unconfirmed moves are skipped as `moved_unverifiable`.
62. **Emails are never guessed.** An address is stored only if it appears literally (text or `mailto:`) on a page
    that was read, case preserved. Verified = on an official page of the current university; outdated = on the old
    university's page after a move; anything the model proposes that is not on a page is dropped. Users can add
    an address only with the page that shows it, which is fetched and checked. Drafting needs a verified address.
63. **No readability/boilerplate stripping for professor pages.** Grounding compares quotes with the full page
    text, so the extraction sees the same text the checks use; contact blocks often sit in what readability
    tools drop.
64. **The fetch worker (`workers/fetch`) checks every browser request** (navigation, sub-resources, redirects)
    against private, loopback, link-local and metadata ranges after DNS resolution, blocks images/media/fonts, and
    needs a shared secret. Chromium resolves DNS itself, so a rebinding race between the check and the connection
    is possible; the worker runs on its own network with no route to internal services to contain that.
65. **Scholarly APIs:** OpenAlex, Semantic Scholar (unauthenticated, throttled per host), DBLP and ORCID public
    API. No contact email is sent to OpenAlex's polite pool, to keep the operator's address out of third-party
    logs. Between namesakes the lookup never guesses: it needs an ORCID or an affiliation match.
66. **Outreach tabs are derived from status** (`To contact`, `Contacted`, `Replied`, `Closed`). `follow_up_due`
    is computed at read time from `contacted` + a past follow-up date, in SQL and in TS. Mark Sent freezes a
    snapshot of the email in the timeline and sets follow-up = sent + the user's follow-up days (14 by default).
    The app never sends email.
67. **Professor reports and history are separate tables** (`professor_reports`, `professor_history`) rather than
    generic ones, mirroring the opportunity tables so the admin queue, edit-apply and merge code stay simple and
    typed. Merging professors moves outreach (a user who tracked both keeps the kept record's entry and gains the
    other's timeline and notes), drafts, emails, publications, reports and history.
68. **Deferred from Phase 5:** mailbox import and reply detection (Phase 5b); credits for professor searches
    (Phase 6/9 ledger); "fill from page" for hand-added professors; deleting stored emails from the edit form
    (they can be reported); semantic "match from catalog" for opportunities (professors only for now).

## Phase 5b — Mailbox import

69. **Mailbox sync has its own state on `mailbox_connections`**, not a `research_runs` row: research runs allow one
    active run per user, and a user must be able to sync a mailbox while a professor search runs. Same resumable
    pattern (`advanceMailboxSync` → `more|done`, Inngest step loop or in-process `after()`), a heartbeat, and a
    15-minute stale sweep. A daily job (05:00 UTC) re-syncs active connections so new replies and aging follow-up
    advice appear without the user asking.
70. **Gmail and Graph are called with `fetch` directly, not `safe-fetch`.** The hosts are fixed
    (`gmail.googleapis.com`, `graph.microsoft.com`); Graph `@odata.nextLink` is followed only when it starts with
    the Graph base URL. 401/403 mark the connection "needs reconnecting"; 429/5xx retry once.
71. **Read-only scopes only** (`gmail.readonly`; `Mail.Read` + `User.Read` + `offline_access`). Gmail reuses the
    Google sign-in OAuth client; Outlook needs a Microsoft Entra app configured in Admin → Site settings. Tokens are
    sealed with the master key under a per-user context (`mailbox:tokens:<userId>`); disconnecting revokes at
    Google (Microsoft has no revoke endpoint) and overwrites the tokens with an unusable sealed value.
72. **What counts as outreach:** sent mail since the chosen date to at most 5 To recipients, at a university-looking
    domain (`.edu`, `.ac.xx`/`.edu.xx`, "uni/univ/university/college…" labels, or a domain the user lists), that
    contains a scan keyword (or goes to a listed domain). Everything else in the thread is ignored and not stored.
    Bodies are stored without quoted text and without the signature (the closing and name line are kept).
73. **Reply reading is rules first, AI optional.** Deterministic patterns classify declined / meeting / positive /
    on hold / replied and quote the matching sentence; bounces (mailer-daemon, DSN subjects), auto-replies
    (`Auto-Submitted`, out-of-office subjects) and "not read" receipts are separated. If AI is available
    (`mail_classify` feature), it may refine the latest human reply, but only with a quote that literally appears in
    the reply; on any AI failure the rules result stands.
74. **The import never changes a reply status by itself.** It records facts (sent emails, replies, bounces on the
    timeline, each once, keyed by provider message id; `to_contact`/`drafting` → `contacted`), and turns reply
    outcomes into suggestions the user confirms or dismisses (SPEC §G.4). A decided suggestion is keyed by
    outcome + last inbound date so it is not asked again unless something new arrives. One notification per sync:
    "N replies detected; review suggested statuses".
75. **Matching contacts to professors:** exact email on a visible record first, then same name (trigram + name
    rule) at the same registrable domain as the profile page; two different catalog candidates → no match (never
    guess). Unmatched threads stay unlinked with "Link to professor" / "Add as professor"; no placeholder records.
    University for unmatched recipients comes only from a catalog record at the same organisation; country only from
    an unambiguous TLD (`.edu` → US, `.uk` → GB, ccTLDs).
76. **Bounces:** confirming a bounce marks an address the user added as outdated; a catalog address is reported to
    admins (`wrong_email`) instead of being changed. "Find current address" reads the professor's official page and
    proposes only an address literally on it (other than the bounced one).
77. **Admin visibility of imported mail follows an owner-only setting** (`app_settings.admin_mail_visibility`, like
    key reveal). The disclosure shown before connecting states the current value; the callback refuses the
    connection if the value changed during the OAuth round trip; a mailbox is admin-visible only if it was
    connected while the setting was on (`admin_visible_at_connect`). Admin views list threads (no bodies) and are
    audited. "Delete imported mail" removes threads and every timeline entry the import added.
78. **Exports use `exceljs`:** Summary, one sheet per mailbox (Professor, University, Country, Email, Field,
    Subject, Body, First sent, Follow-ups, Response, Status, Follow-up?, Next action), and Suggested Professors
    (saved, never written to, not found in any mailbox; priority, recruiting quote, profile link). Cells that start
    like a formula are prefixed with `'`. CSV is one file with a Mailbox column.
79. **Follow-up advice:** HIGH = positive/meeting with no news for 14+ days; Maybe = strong or unknown fit, one
    email 14+ days old (or two emails, the last 21+ days old); Wait = sent under 10–14 days ago or a recent reply;
    No = declined, bounced, 3+ unanswered, silent for 90+ days (or 60+ after a reply), or a weak fit (grade C).

## Phase 6 — Contextual AI and Coach

80. **Credits are a ledger plus a cached balance** (`credit_ledger`, `credit_balances`, SPEC §M.5). Every change is one
    ledger row written in the same transaction as an atomic conditional `update … set balance = balance + Δ where
    balance >= cost`, so two concurrent actions can never spend the same credits; `balanceMismatches()` reconciles.
    Pools: `general` and `coach`. Costs are per action in `app_settings.credits` (nothing seeded: a missing cost is
    free and the admin sees a warning).
81. **Charging rule:** credits are reserved after `resolveClient` says which key will be used. Platform-key calls
    are charged; own-key calls only when the BYOK exemption is off; owner/admins never when "Owner and admins bypass
    limits" is on. A failed call refunds in full (`withCredits`); a discovery run is charged at start and refunded by
    reference (`run:<id>`) if it fails or is swept as stale.
82. **Chat streams as NDJSON from a route handler** (`/api/chat/[threadId]`), not the AI SDK UI protocol: the client
    reads events (`user`, `text`, `tool`, `done`, `error`). Stop aborts the request; the server keeps what was
    written and charges it, or refunds when nothing was written. `lib/ai` stays the only AI SDK importer
    (`streamChat` with tools defined as plain `{description, inputSchema, execute}`).
83. **Tools that change data only propose** (`update_tracking`, `create_reminder`, `open_composer`). The proposal is
    stored on the message and applied when the user clicks Apply, after the same validation and ownership checks
    run again. Read tools see only the user's own data and the shared catalog. No tool reaches roles, plans,
    payments, credits, keys, settings or other users.
84. **History sent to the model is the last 24 messages**, with a note that older ones are omitted (no automatic
    summarisation, which would spend credits silently). Context (profile, entity facts and sources, status and
    notes) is rebuilt each turn and wrapped in `<untrusted>`.
85. **Copy Context and chat context are the same sections** (`lib/chat/context.ts`), so what the user can copy is
    what the model sees; no internal ids, keys or other users' data.
86. **Web lookup is opt-in per message**: a checkbox showing its credit cost, behind the `chat_web_lookup` flag; at
    most one search plus one page read per answer, citations stored on the message.
87. **Admins see chat ratings aggregated** (chat type, model, up/down counts), never message text.

## Phase 7 — Documents and OCR

88. **One file per upload request** (`POST /api/documents`, multipart) so the browser shows per-file progress with
    XHR; Server Actions are not used for files (body limits, no progress). The type comes from magic bytes; text
    types (TXT/MD/TEX) must be valid UTF-8 without NULs and carry their extension. SVG and anything else is refused.
89. **Storage layout:** `${userId}/documents/${docId}/v${n}-${safeName}`; every file version and every text version
    is kept (`document_files`, `document_texts`); quota counts all file versions. Account deletion removes the whole
    `${userId}/` prefix.
90. **Viewing:** `/api/documents/[id]/file` checks ownership and redirects to a signed URL valid 5 minutes. The
    bucket's origin (derived from `S3_*`) is added to CSP `img-src`/`frame-src` so PDFs and images show inline;
    nothing else is relaxed.
91. **Scan detection and OCR:** a PDF averaging under 200 non-space characters a page, or any image, goes to OCR
    with `resolveClient("ocr")` (the file sent as an attachment; prompt logs never include file bytes). OCR is
    charged per page (`ocr_page`), reserved first and refunded on failure. Without credits or a model, a scan is
    `failed` with the reason and a Retry; a PDF that has a text layer stays usable.
92. **Chat paperclip:** up to 3 of the user's own documents per message; their text (first 6,000 characters each)
    is added to the context as untrusted data, and `read_document_excerpt` reads around a phrase. The Coach sees
    the list of documents. The default CV's text (first 3,000 characters) feeds the profile embedding.
93. **"Where it's used"** shows email drafts whose attachment list names the document; explicit links to
    applications and projects come with Phase 8.

## Phase 8 — Projects and the CV system

94. **One `entity_links` table, pairs stored in a fixed order** (`orderPair`) so a link is the same row from both
    sides and removing it anywhere removes it everywhere. Allowed pairs: an item (project, document, CV version,
    statement, email draft) with a target (opportunity, professor), or two projects. Both ends are re-checked for
    ownership/visibility on every add and display; dead ends are skipped and cleaned when an item is deleted. The
    `highlight` flag on a project ↔ target link pre-selects it when tailoring.
95. **CVs are lines (`cvs`) of immutable versions (`cv_versions`).** Every edit, tailoring, repair or "shorten"
    creates a new version; manual edits are a single autosaved draft per CV until "Save version". Text files live
    in the version row; binary assets (images, fonts) in object storage, referenced by key and shared between
    versions (deleted with the last version using them). Version numbers are allocated under a row lock.
96. **Templates are generated, not filled by AI.** Three LaTeX templates built from the profile and projects, with
    every value escaped (`tex()`), only http(s)/mailto links, and only standard TeX Live packages.
97. **Uploads:** `.tex` or `.zip` (≤ 10 MB, ≤ 100 files, ≤ 30 MB expanded), the same path rules as the worker
    (no `..`, absolute paths, `latexmkrc`, `texmf.cnf`, or unknown extensions), `__MACOSX` and dotfiles dropped, a
    single top folder stripped. The main file is `main.tex` or the only document; otherwise the user picks it.
    XeLaTeX is chosen when `fontspec` is loaded.
98. **Compile results are honest:** `unavailable` when no worker is configured (no fake PDF), PDFs kept only in
    object storage, logs turned into readable errors with line numbers and hints (`explainLog`), warnings shown
    but not blocking. Missing packages, missing fonts and timeouts are `unrepairable`: AI repair stops at once
    with the actionable message.
99. **AI repair is minimal patches:** exact find/replace edits that must each match once, applied, saved as a new
    version and compiled; at most 3 attempts, each charged `cv_repair`. Runs in the background (it can take
    minutes); progress is stored on the failed version's `meta.repair`.
100. **Tailoring and fact check:** the model returns a full LaTeX file using only the base CV, profile, selected
     and highlighted projects, the default CV text and the target's facts. A deterministic check flags every
     number, year, grade, percentage, URL and email in the output that appears in none of those sources; the
     user sees them on the version. It cannot judge rewritten prose; the prompt forbids invention.
101. **Word diff** is an LCS over word/whitespace tokens after trimming the common prefix and suffix, falling back
     to lines (then to replace-all) above a size cap so it can't stall the server.
102. **Statements:** outline first (saved on the statement, editable), then the text; every generation and every
     save is an immutable version; a word count flags the limit; PDF export renders escaped Markdown (headings,
     lists, bold, italics) through a LaTeX template with the worker.
103. **Application workspace** is a page (`/dashboard/workspace?target=…`): target requirements, linked items,
     and a workspace chat on the left; CV, statement, email and notes tabs on the right. The divider is
     draggable and keyboard-adjustable, saved in `profiles.preferences.workspaceSplit`; on mobile the panes are
     tabs. The workspace chat can propose `tailor_cv` and `link_items`; both apply only on click.

## Phase 9 — Plans and manual payments

104. **A payment request exists from "Choose plan"** (status `draft`) so its reference (`SC-XXXX-XX`, no 0/O/1/I)
     stays the same while the user pays; drafts are invisible to admins. Submitting the proof moves it to
     `pending`; `needs_info` → re-submit with a reply; `approved`, `rejected`, `reversed` are final.
105. **Approval is idempotent at two levels:** the status change is a conditional update inside the transaction
     (only one concurrent approver wins), and `credit_ledger` has a partial unique index on (ref, pool, reason) for
     `plan_purchase`, `reversal` and `starter`, so a grant can't be written twice even by a bug elsewhere.
106. **Plans in force** are rows in `user_plans` (latest started, not ended, not expired). A new approval ends the
     previous plan. When a plan ends: the user returns to the default plan; unused credits expire only if the
     admin turned that on (ledger `expiry` entries). Warnings 7 days and 1 day before. The daily job does this;
     plan *enforcement* reads `endsAt` directly, so it is correct even without jobs.
107. **Reversal** writes negative `reversal` entries equal to what was granted (balances may go negative; AI
     stops until positive, because `reserve` needs funds) and needs a fresh second factor.
108. **Proofs** are images or PDFs checked by magic bytes, ≤ 10 MB, in object storage under the user's prefix,
     viewable by the owner and admins through 5-minute signed links. Without storage, the proof step says so.
109. **Plan allowances** apply only when the user has a plan: deep searches, searches per day and the storage
     quota. Without a plan nothing extra is restricted (credits still apply). Admins can change a user's plan,
     optionally granting its credits.

## Phase 10 — God's Eye admin

110. **Impersonation ("view as") is a signed cookie plus a database row.** The cookie is
     `<id>.<ro|rw>.<HMAC(AUTH_SECRET)>`; the row (`impersonations`) holds the admin, the target, the reason and
     whether the owner approved write mode, and ends after 60 minutes. `requireUser` swaps in the target user only
     when the cookie verifies, the row is active and belongs to the signed-in admin, and the target is not an
     administrator (unless the viewer is the owner); otherwise the cookie is ignored. The cookie can only narrow
     what the row allows.
111. **Read-only is enforced before the app runs:** the proxy (now also matching `/api`, except Inngest and health)
     rejects every non-GET request while a view-as cookie is present unless it verifies as `rw`; only the
     stop/refresh/write endpoints pass. `requireUser` also refuses server actions in read-only mode. Admin pages are
     closed while viewing; a red banner with Stop is always shown. Actions in write mode are audited under the
     administrator (`auditActor` uses the impersonator).
112. **Admins opening a user's document, CV or stored AI conversation is audited** (`admin.document_view`,
     `admin.cv_view`, `admin.ai_log_view`), through admin-only routes that return signed links.
113. **Overview charts are single-series SVG** (spend per day, requests per feature, signups per week) in the
     `--primary` hue with native hover titles and a table view; spend by provider is listed as text rather than a
     multi-colour stack.
114. **System page:** health (database, storage, jobs, LaTeX and browser workers, email), recent runs, failed jobs
     with Retry (documents, compiles, mailbox syncs), versions and migration count; owner-only danger zone
     (maintenance, revoke all sessions, re-seal secrets) behind a fresh second factor.
115. **Master-key rotation now also re-seals mailbox OAuth tokens and the Microsoft client secret** (missed when
     Phase 5b added them); `MICROSOFT_SECRET_CONTEXT` moved to the dependency-free constants so the CLI script can
     import it.

## Phase 11 — Automation and hardening

116. **Scheduling has one entry point** (`lib/automation/schedule.ts`: `runHourly`, `runDaily`, sweeps), called by
     Inngest crons or, without Inngest, by an in-process timer started from `instrumentation.ts`. Each task takes a
     Postgres advisory lock so several app instances never run it twice. Inside the timer `after()` is unavailable,
     so dispatch falls back to detached promises.
117. **Reminders** run hourly and fire for users whose local hour is 08; every (user, item, offset) is recorded in
     `reminder_sends` with a unique index, so retries never repeat a reminder. Email copies are batched into one
     message per user per day.
118. **Auto-recommendations** claim a (user, local date, slot) row first (unique), then check feature flags, the
     plan allowance (own keys are exempt), the daily credit cap, and start one quick run. Because a user can have
     only one active run, "both" alternates: opportunities in the morning, professors in the evening. Seven
     finished runs in a row with no results, a credit failure or a key failure pause them with a notification.
119. **Retention** is daily and only deletes what the policy says: AI bodies (per setting), notifications (90 d),
     expired sessions, old rate-limit counters, unsubmitted payment drafts (30 d), export files (24 h), and audit
     events only when the owner set a period (minimum 90 days), through the trigger's purge flag.
120. **Data export ZIP** is built in the background (JSON of every owned record, every file version, every CV PDF,
     a README), stored under the user's prefix, and downloadable for 24 hours through fresh 5-minute links.
121. **Global search** queries only the user's own records (plus users and catalog items for admins) with substring
     and `pg_trgm` similarity; pages and quick actions are matched client-side.
122. **CSV import** validates each row with the hand-add schema, links rows that match the catalog or the user's
     own items instead of duplicating them, creates the rest as private `import` records (unverified, no page
     fetched), and adds notes only to newly saved items so existing tracking is never overwritten.
123. **Publication import** reads the public ORCID works list or Crossref by DOI through the SSRF-guarded fetcher;
     the user picks what to add and saves the form.
124. **Backups (Docker):** a `backup` service (Postgres 17 client + MinIO client, internal network only) dumps
     nightly into the bucket and prunes after 14 days. An `ops` profile service runs operator commands.
125. **IDOR suite** (`tests/integration/idor.test.ts`) calls every owned-resource service as another user with the
     owner's ids: opportunities, tracking, professors, outreach notes, drafts, documents, projects, links, CVs,
     statements, chats, API keys, payments, exports and mailboxes.

## Phase 12 — Handover

126. Operator documentation is `docs/RUNBOOK.md` (daily checks, schedules, backup/restore, recovery, secret
     rotation, providers, support, upgrades); user documentation is `docs/USER_GUIDE.md`. Screenshots are not
     committed: the UI changes faster than images can be kept current.


## After launch — Vercel and polish (2026-12)

127. **Proxy stays light.** `proxy.ts` runs as its own function on Vercel, so it imports no database layer: setup
     state comes from `lib/security/setup-state.ts` (Neon HTTP driver, or `pg` when self-hosted). While required
     env vars are missing or weak it serves a 503 page that names them (never values); on Vercel
     `instrumentation-node.ts` logs instead of `process.exit`, and the in-process scheduler never starts there.
128. **Section tabs follow the client pathname.** Layouts are not re-rendered between sibling pages, so tab bars
     (`components/shell/sub-nav.tsx`) use `usePathname()`; `x-pathname` is only for server-side redirects.
129. **CV text escaping covers Unicode.** `tex()` maps Greek letters, maths symbols, typographic punctuation and
     currency signs to TeX, folds other accented letters to their base letter and drops characters pdflatex cannot
     print (emoji, non-Latin scripts), so profile text can't stop a compile. Templates use only packages in the
     TeX Live *medium* scheme (Modern uses TeX Gyre Heros); CI compiles every template and a statement with
     awkward data (`scripts/check-cv-templates.ts`).
130. **Job locks are transaction-scoped** (`pg_try_advisory_xact_lock` inside one open transaction): session locks
     leak through PgBouncer/Neon pooled connections.
131. **Vercel Cron fallback.** Without Inngest, `/api/cron` (Bearer `CRON_SECRET`, else 404) runs sweeps and hourly
     work on every call and daily work only in the 03:00 UTC hour; `vercel.json` calls it daily. Reminders now go
     out at the first run at or after 08:00 local (still once per item and offset).
132. **Uploads are capped at 4 MB on Vercel** (`lib/uploads/platform.ts`): Vercel rejects bodies over 4.5 MB before
     the app runs. Other hosts keep the configured limits.
133. **Audit retention** accepts any whole number of days from 1 (owner only; blank keeps everything).
