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
