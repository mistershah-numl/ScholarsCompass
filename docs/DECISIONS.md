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
