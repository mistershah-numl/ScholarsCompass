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
26. **Setup wizard steps 4–6** (AI keys, key policy, models) arrive with the key system in Phase 2. The Phase 1
    wizard is token, owner, owner 2FA, identity, access mode, and health. The step is derived from real state, so a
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
