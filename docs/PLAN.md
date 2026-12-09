# Scholar Compass — Build Plan

Source of truth: `docs/BUILD_PROMPT.md` (BP) and `docs/SPEC.md` (SPEC). Where they conflict, BP wins.

> **Status of inputs.** `docs/SPEC.md` is **not in the repository yet**. Phases 0–2 are fully specified by BP
> and can proceed. Phases 3+ depend on SPEC sections (onboarding fields, §C app shell, §E saving, §F link
> rules, §M plans, §Q acceptance scenarios, the conceptual data model, visual direction). Items marked
> **(SPEC)** below need it before they can be built faithfully.

Legend: ☐ to do · ◐ in progress · ☑ done

---

## Phase 0 — Scaffold ☑

| Task | Files |
|---|---|
| ☑ Next.js 16 (App Router, TS strict, Cache Components), pnpm | `package.json`, `next.config.ts`, `tsconfig.json` |
| ☑ Tailwind v4 + shadcn/ui + lucide, light/dark, gold accent tokens | `app/globals.css`, `components.json`, `components/theme-provider.tsx` |
| ☑ Env validation (zod), refuses to boot on missing/weak secrets | `lib/env.ts`, `instrumentation.ts`, `instrumentation-node.ts`, `scripts/env-check.ts` |
| ☑ Drizzle + Neon WebSocket driver, `node-postgres` switch, single `db` | `lib/db/index.ts`, `lib/db/schema/index.ts`, `drizzle.config.ts` |
| ☑ First migration: vector, pg_trgm, citext, pgcrypto | `drizzle/0000_enable_extensions.sql`, `scripts/db/migrate.ts` |
| ☑ Health endpoint (cold-start tolerant) | `app/api/health/route.ts`, `lib/db/health.ts` |
| ☑ Pino logger with secret scrubbing | `lib/logger.ts`, `lib/security/redact.ts` |
| ☑ Static security headers (HSTS, XFO, Referrer, Permissions) | `next.config.ts` |
| ☑ ESLint guardrails: AI SDKs only in `lib/ai`, DB drivers only in `lib/db` | `eslint.config.mjs` |
| ☑ Vitest unit + DB integration tests | `vitest.config.mts`, `**/*.test.ts`, `tests/integration/` |
| ☑ LaTeX worker (sandboxed latexmk, shared secret, limits) | `workers/latex/*` |
| ☑ Docker: app image, compose (Postgres+pgvector, MinIO, LaTeX, migrate, Caddy) | `Dockerfile`, `docker-compose.yml`, `Caddyfile`, `.env.compose.example` |
| ☑ CI: typecheck/lint/test/migrate/build, compose validation, worker smoke test | `.github/workflows/ci.yml` |
| ☑ CLAUDE.md, README skeleton, DECISIONS | `CLAUDE.md`, `README.md`, `docs/DECISIONS.md` |

## Phase 1 — Setup wizard, auth, roles, access modes ☑

| Task | Files |
|---|---|
| ☑ Schema: `users` (citext email), `user_roles` (single owner by unique index), `sessions` (incl. meta), `user_totp`, `recovery_codes`, `oauth_accounts`, `password_reset_tokens`, `app_settings` (single row, versioned), `invites`, `allowlist_entries`, `audit_events` (immutable via triggers), `notifications`, `rate_limits` | `lib/db/schema/{auth,settings,audit}.ts`, `drizzle/0001_*`, `drizzle/0002_*` |
| ☑ First-party auth: argon2id, DB sessions (hashed tokens), optional Google OAuth (DECISIONS #21) | `lib/auth/*`, `app/api/auth/google/*` |
| ☑ TOTP 2FA (enrol, verify, replay protection, recovery codes), mandatory for owner/admin; fresh-2FA helper | `lib/auth/{totp,recovery-codes,service}.ts`, `app/(public)/two-factor/*`, `app/(public)/login/two-factor` |
| ☑ `requireUser/requireAdmin/requireOwner`; admin routes 404 for non-admins | `lib/auth/guards.ts` |
| ☑ Settings service (versioned, audited diff, secrets masked) | `lib/settings/index.ts`, `lib/audit/index.ts` |
| ☑ `proxy.ts`: nonce CSP, setup redirect | `proxy.ts`, `lib/security/csp.ts` |
| ☑ `/setup` wizard: token → owner → owner 2FA → identity → access mode → health → lock (AI steps added in Phase 2) | `app/setup/*`, `lib/setup/index.ts` |
| ☑ Sign-up / login / logout / password reset (email via Resend or SMTP; honest "not configured") | `app/(public)/*`, `lib/email/*` |
| ☑ Access modes private / invite-only / allowlist / public (+Turnstile), maintenance, suspend/ban pages | `lib/access/*`, `app/(public)/{private,maintenance,suspended}` |
| ☑ Admin: Access (mode, maintenance, invites, allowlist, feature flags), Users (suspend/ban/reactivate/sign out/roles), Site (identity, logo, email, Google, Turnstile) | `app/dashboard/admin/*` |
| ☑ Sessions UI: list + revoke; change password; recovery codes; disable 2FA | `app/dashboard/settings/security/*` |
| ☑ Rate limiting (Postgres default, Upstash optional) | `lib/rate-limit/index.ts` |
| ☑ CLI: `admin:create`, `admin:promote`, `admin:reset-2fa`, `admin:reset-setup`, `admin:reset-password`, `db:backup` | `scripts/admin/*`, `scripts/db/backup.ts` |
| ☑ Tests: unit (policy, crypto, TOTP, CSP, grants, roles, uploads), DB integration (single owner, invites under concurrency, TOTP replay, sessions, reset tokens, audit immutability, settings versioning, rate limits), Playwright exit check | `**/*.test.ts`, `tests/integration/auth.test.ts`, `e2e/setup-and-access.spec.ts`, `playwright.config.ts` |

## Phase 2 — AI key system + admin console (first slice) ☑

| Task | Files |
|---|---|
| ☑ AES-256-GCM with key ring (`KEY_ENCRYPTION_KEY_VERSION`, `KEY_ENCRYPTION_PREVIOUS`), `keys:rotate-master` | `lib/crypto/secretbox.ts`, `lib/ai/rotate.ts`, `scripts/keys/rotate-master.ts` |
| ☑ Schema: `api_keys`, `model_configs`, `model_prices` (Claude 5.5 seeded), `ai_usage`, `ai_logs`, `users.ai_override`, `app_settings.ai` | `lib/db/schema/ai.ts`, `drizzle/0003*`, `drizzle/0004*` |
| ☑ `resolveClient` / `resolveSearch` (platform / BYOK / hybrid, per-feature policy, per-user override, no silent fallback) | `lib/ai/client.ts`, `lib/ai/policy.ts`, `lib/ai/search.ts` |
| ☑ Key tests for all 9 providers; auto-invalidate on 401/403, quota on 402; notify | `lib/ai/provider-http.ts`, `lib/ai/keys.ts` |
| ☑ Usage logging, cost estimate, per-key caps, platform budget (+ alert), per-user daily limits | `lib/ai/usage.ts`, `lib/ai/pricing.ts` |
| ☑ Settings → API keys (add/test/relabel/default/cap/model/delete, usage, disclosure, key access history) | `app/dashboard/settings/api-keys/*` |
| ☑ Setup wizard steps 4–6 | `app/setup/ai-steps.tsx` |
| ☑ Admin → AI: keys, policy & limits (+ owner-only key reveal toggle), models (live lists, BYOK allowlist), prices, usage | `app/dashboard/admin/ai/*` |
| ☑ Admin console: overview, user detail (keys + reveal, AI activity, sessions, audit, AI override), audit log + CSV | `app/dashboard/admin/{page,users/[id],audit}` |
| ☑ In-app notifications (bell + page) | `lib/notifications`, `app/dashboard/notifications` |
| ☐ `credit_ledger` (pools) — waits for SPEC | — |
| ☑ Tests: ciphertext ≠ plaintext, rotation, hybrid matrix, no-fallback, caps/budgets, price_missing, audit filters/CSV; E2E wizard + admin pages | `lib/ai/*.test.ts`, `tests/integration/ai.test.ts`, `lib/audit/filters.test.ts`, `e2e/` |

## Phase 3 — App shell, onboarding, profile, settings ☑ (SPEC)
Sidebar (collapsible, mobile drawer), 4-step onboarding **(SPEC fields)**, profile, settings, theme, `/privacy` + `/terms` templates bound to settings, Delete my account. E2E: signup → onboarding → reload persists every field.

| Done | Where |
|---|---|
| ☑ `profiles` + `email_change_tokens` tables (migration 0005), `app_settings.legal` | `lib/db/schema/profile.ts` |
| ☑ Sidebar shell (collapsible, cookie-backed; mobile drawer), theme sync | `components/shell/*`, `app/dashboard/layout.tsx` |
| ☑ 4-step onboarding, resumable, forward-only progress | `app/onboarding/page.tsx`, `components/profile/profile-forms.tsx`, `lib/profile/*` |
| ☑ Profile page with strength score; admin user detail shows profile | `app/dashboard/profile/*` |
| ☑ Settings: account (name, email change by link), notifications, appearance, data (export, delete account) | `app/dashboard/settings/*`, `lib/account/index.ts` |
| ☑ `/privacy` and `/terms` generated from settings; editable extras in Site settings | `lib/legal/*`, `app/(public)/{privacy,terms}` |
| ☑ Tests: schema units, legal units, profile/account integration, onboarding persistence E2E | `tests/integration/profile.test.ts`, `e2e/` |

## Phase 4 — Opportunities ☑ (SPEC)
Schema (opportunities, programs/scholarships views, saved items, statuses), SSRF-guarded link verifier, grounded discovery via `resolveSearch`, open-now date checks, dedup constraints + merge, filters, detail, Kanban (`@dnd-kit`, keyboard), bulk actions, deadlines page. Fixed-date filtering test, repeat-run no-duplicate test.

| Done | Where |
|---|---|
| ☑ Schema (migration 0006): universities, opportunities (+ deadlines, history, reports, dismissals), saved items, application events, research runs, personal deadlines, deadline marks, calendar feeds; partial unique dedup indexes | `lib/db/schema/opportunities.ts`, `drizzle/0006_opportunities.sql` |
| ☑ Date rules: local deadline → instant (23:59:59 in the institution's zone, DST-safe), open state in SQL and TS | `lib/opportunities/dates.ts`, `lib/opportunities/index.ts` |
| ☑ SSRF-guarded fetch (every resolved IP checked, manual redirects, size/time caps), robots.txt, soft-404 detection | `lib/net/*` |
| ☑ Grounded discovery runs (brief → queries → search → read → verify → rank), budgets, cancel, skipped-with-reason list, refresh of existing catalog rows | `lib/discovery/opportunities.ts`, `app/dashboard/opportunities/runs/*`, `app/api/runs/[id]` |
| ☑ Fetch details for a pasted link (grounded fill-in), manual add/edit/delete of private items | `lib/discovery/fetch-details.ts`, `app/dashboard/opportunities/{new,[id]/edit}` |
| ☑ Discover / Catalog / Saved tabs, filters, cards or table, detail page with evidence, fit and eligibility | `app/dashboard/opportunities/*`, `components/opportunities/*` |
| ☑ Applications: Kanban (drag + keyboard), list, archive, bulk actions, checklist, notes, CSV export | `app/dashboard/applications/*`, `components/opportunities/{kanban,applications-list,tracking-panel}.tsx` |
| ☑ Deadlines: grouped list, month grid, personal deadlines, done/snooze, per-item .ics and a private calendar feed | `app/dashboard/deadlines/*`, `lib/deadlines/*`, `app/api/calendar/[token]` |
| ☑ Reports, suggested edits, catalog suggestions; admin Catalog (queue, records, duplicates, merge, re-check) | `lib/opportunities/admin.ts`, `app/dashboard/admin/catalog/*` |
| ☑ Link re-check (on demand) with saver notifications | `lib/opportunities/link-check.ts` |
| ☑ Tests: fixed-date states/filters, upsert and repeat-run no-duplicates, one active run, IDOR, merge; SSRF/robots/html units; E2E add → applications → deadlines and admin catalog render | `tests/integration/opportunities.test.ts`, `lib/net/net.test.ts`, `lib/opportunities/dates.test.ts`, `e2e/` |

## Phase 5 — Professors + Deep Research Engine ☑ (SPEC)
Inngest setup; research pipeline steps (brief → fan-out → multi-provider search → deep fetch + headless worker `workers/fetch` → Zod extraction → affiliation/email/activity/link verification → pgvector + keyword + recruiting scoring → dedup/already-contacted filter → report); `embeddings`, `research_runs`; OpenAlex/Semantic Scholar/DBLP/ORCID clients; professor tabs/statuses/detail, email drafting, Mark Sent, weekly re-verification. Recorded-fixture tests.

| Done | Where |
|---|---|
| ☑ Schema (migration 0007): professors, emails, publications cache, history, reports, outreach + events, email drafts, embeddings (pgvector 1536, HNSW), `research_runs.state` | `lib/db/schema/{professors,embeddings}.ts`, `drizzle/0007_professors.sql` |
| ☑ Inngest client, functions (research run, weekly re-verify, weekly link re-check, sweeper) and `/api/inngest`; in-process fallback | `lib/jobs/*`, `app/api/inngest/route.ts`, `lib/research/runs.ts` |
| ☑ Resumable step pipeline for professor search (quick/deep budgets) and opportunity discovery | `lib/discovery/{professors,opportunities}.ts` |
| ☑ Headless fetch worker with SSRF checks per request; JS-page fallback in the page reader | `workers/fetch`, `lib/net/{headless,page-reader,html}.ts` |
| ☑ OpenAlex / Semantic Scholar / DBLP / ORCID clients (no namesake guessing) | `lib/scholar` |
| ☑ Verification: affiliation (newest official source), emails (literal only), activity, fit (semantic + topics + recruiting) | `lib/professors/verify.ts`, `lib/embeddings` |
| ☑ Professors page: Discover, To contact / Contacted / Replied / Closed, Catalog; filters, best match, CSV export | `app/dashboard/professors/*`, `components/professors/*` |
| ☑ Detail (overview, publications, outreach, related), add/edit by hand, add email with source, re-check, report, suggest edit | `app/dashboard/professors/[id]/*` |
| ☑ Email drafting (purpose, language, length, points), rewrites, word count and spam hints, copy/mailto, Mark Sent, do-not-email confirmation | `lib/professors/drafts.ts`, `components/professors/email-composer.tsx` |
| ☑ Follow-ups on the dashboard, deadlines page and calendar feed; no-response suggestion | `app/dashboard/page.tsx`, `lib/deadlines` |
| ☑ Admin: professor queue, records, duplicates, merge, publish, record edit; worker/jobs/semantic status on overview | `lib/professors/admin.ts`, `app/dashboard/admin/catalog/*` |
| ☑ Tests: recorded-fixture run (moved professor at new university, guessed email never stored, already-contacted filtered, repeat runs no duplicates), Mark Sent + tabs, owner scoping, merge/publish; scholar/verify/normalize units; worker units; E2E declined → Closed persists after reload | `tests/integration/professors.test.ts`, `lib/{scholar,professors}/*.test.ts`, `workers/fetch/lib.test.ts`, `e2e/` |

## Phase 5b — Mailbox import ☑ (DB/E2E verification pending: database credentials in `.env` rejected on 2026-12-07)
| Item | Where |
|---|---|
| ☑ Schema: `mailbox_connections`, `mailbox_threads` (migration 0008); Microsoft app + admin-visibility settings | `lib/db/schema/mailbox.ts`, `drizzle/0008_mailbox.sql` |
| ☑ Gmail (`gmail.readonly`) and Graph (`Mail.Read`) OAuth, sealed tokens, refresh, revoke, disclosure gate | `lib/mailbox/oauth.ts`, `app/api/mailbox/*` |
| ☑ Read-only API clients (Gmail threads, Graph conversations), parsing, quote and signature stripping | `lib/mailbox/providers.ts`, `lib/mailbox/parse.ts` |
| ☑ Outreach detection, reply rules (+ optional grounded AI), bounces, auto-replies, follow-up advice | `lib/mailbox/classify.ts`, `lib/mailbox/sync.ts` |
| ☑ Resumable sync (Inngest or in-process), daily re-sync, notification for new suggestions | `lib/mailbox/sync.ts`, `lib/jobs/*` |
| ☑ Linking to professors/outreach, confirm/dismiss suggestions, bounce handling + corrected address, add/link by hand | `lib/mailbox/index.ts`, `components/professors/mailbox-thread.tsx` |
| ☑ Settings → Mailboxes (disclosure, status, scan settings, sync, disconnect, delete imported mail) | `app/dashboard/settings/mailboxes/*` |
| ☑ Professors → Mailbox (per-mailbox views, filters), outreach tab card, discovery skips mailbox contacts | `app/dashboard/professors/mailbox/*`, `lib/discovery/professors.ts` |
| ☑ XLSX (Summary, per mailbox, Suggested Professors) and CSV export | `lib/mailbox/export.ts` |
| ☑ Admin: Microsoft app, owner-only visibility toggle, audited per-user mail view; privacy page and data export | `app/dashboard/admin/site/*`, `app/dashboard/admin/users/[id]/mail`, `lib/legal`, `lib/account` |
| ☑ Tests: fictional Gmail/Graph fixtures; parse/classify/provider units; integration (statuses, bounce, advice, linking, confirm flow, re-sync idempotent, xlsx read back, delete); E2E empty states | `lib/mailbox/*.test.ts`, `tests/integration/mailbox.test.ts`, `e2e/` |

## Phase 6 — Contextual AI + Coach ☑ (DB/E2E verification pending)
| Item | Where |
|---|---|
| ☑ Credit ledger + balances (reserve/settle/refund, atomic, reconciliation), per-action costs, BYOK/admin rules | `lib/credits`, `lib/db/schema/credits.ts`, migration 0009 |
| ☑ Credits wired into discovery runs, drafts/rewrites, Fetch details, mailbox AI | `app/dashboard/*/actions.ts`, `lib/professors/drafts.ts`, `lib/discovery/*` |
| ☑ Streaming chat with tools (`streamChat`), NDJSON route, Stop, Regenerate, ratings, Use as note | `lib/ai/client.ts`, `lib/chat`, `app/api/chat/[threadId]` |
| ☑ Tools: read_profile, read_entity, search_catalog, list_my_saved, update_tracking/create_reminder/open_composer (Apply), web_lookup (opt-in) | `lib/chat/tools.ts` |
| ☑ Opportunity and professor chat, Copy Context dialog | `components/chat/*`, detail pages |
| ☑ Coach page: threads (pin/rename/delete), 5 modes, coach pool | `app/dashboard/coach` |
| ☑ Admin: credit costs, user credit adjustment + ledger, chat feedback | `app/dashboard/admin/credits`, `admin/users/[id]`, `admin/ai/usage` |
| ☑ Tests: credits units; integration (platform-only charging, BYOK exemption, concurrency, refunds, tool proposals, Apply ownership) | `lib/credits/credits.test.ts`, `tests/integration/chat-credits.test.ts` |

## Phase 7 — Documents & OCR ☑ (DB/E2E verification pending)
| Item | Where |
|---|---|
| ☑ Schema: documents, file versions, text versions, custom labels (migration 0010); upload limits in settings | `lib/db/schema/documents.ts` |
| ☑ Upload route (magic bytes, size, quota, per-file progress), replace file, signed view/download (5 min), CSP for the bucket origin | `app/api/documents/*`, `lib/documents`, `lib/security/csp.ts` |
| ☑ Extraction (unpdf, mammoth, text), scan detection, OCR via multimodal model with per-page credits, Force OCR, Retry, stale sweep | `lib/documents/extract.ts`, `process.ts`, `lib/jobs/*` |
| ☑ Library (upload, filters, search in text, sort, usage) and detail (preview, editable text with versions, metadata, versions, usage, default CV, delete) | `app/dashboard/documents/*`, `components/documents/*` |
| ☑ Chat paperclip, `read_document_excerpt`, Coach document list, default CV in the profile embedding | `lib/chat/*`, `lib/embeddings` |
| ☑ Admin document limits; data export lists documents | `app/dashboard/admin/site`, `lib/account` |
| ☑ Tests: detection and extraction from PDF/DOCX/scan fixtures, CSP origins; E2E empty state | `lib/documents/documents.test.ts`, `tests/fixtures/documents` |

## Phase 8 — Projects & CV system ☑ (DB/E2E and live-worker verification pending)
| Item | Where |
|---|---|
| ☑ Schema: projects, entity_links, cvs, cv_versions, statements, statement_versions (migration 0011) | `lib/db/schema/projects.ts` |
| ☑ Projects with AI help (bullets, summary, tags; accept to apply), project chat | `lib/projects`, `app/dashboard/projects/*` |
| ☑ Bidirectional links with type-ahead, highlights for tailoring, on every linkable page | `lib/links`, `components/links/*` |
| ☑ CV templates (3), LaTeX import (.tex/.zip), drafts and immutable versions, rename, duplicate, delete with sent-email warning, default CV export | `lib/cv`, `lib/latex/files.ts`, `app/dashboard/cvs/*`, `app/api/cvs/*` |
| ☑ Compile through the worker, readable errors, warnings, AI repair (≤ 3 compiled attempts), shorten to fit, word diff | `lib/latex/*`, `lib/cv/ai.ts`, `lib/cv/diff.ts` |
| ☑ Tailoring with fact check (unsupported numbers, dates, grades flagged) | `lib/cv/ai.ts`, `lib/cv/factcheck.ts` |
| ☑ Statements: outline → text, versions, word limit, PDF export | `lib/statements`, `app/dashboard/cvs/statements/*` |
| ☑ CVs and drafts page with filters, ZIP of PDFs, bulk delete | `app/dashboard/cvs/page.tsx` |
| ☑ Application workspace (50/50, draggable, remembered; tabs on mobile; workspace chat with tailor_cv/link_items) | `app/dashboard/workspace`, `components/workspace` |
| ☑ Tests: problematic LaTeX fixture set (bounded actionable errors), uploads, templates escaping, diff, fact check, patches, links; worker test (when configured); IDOR/immutability integration; E2E | `lib/latex/latex.test.ts`, `lib/cv/cv.test.ts`, `tests/integration/{projects-cvs,latex-worker}.test.ts` |

## Phase 9 — Plans & payments ☑ (DB/E2E verification pending)
| Item | Where |
|---|---|
| ☑ Schema: plans, receiving_accounts, payment_requests, user_plans; one-grant ledger index (migration 0012) | `lib/db/schema/plans.ts`, `lib/db/schema/credits.ts` |
| ☑ User: plans, balances, current plan, pay page (accounts, copy buttons, QR, reference, exchange note), proof upload, history, ledger, printable receipt | `app/dashboard/plans/*`, `app/api/payments/*` |
| ☑ Admin: queue with filters, review (proof inline, mismatch, duplicates), approve (transactional, idempotent), reject, request info, reverse (fresh 2FA) | `app/dashboard/admin/payments/*`, `lib/plans` |
| ☑ Admin: plans CRUD, receiving accounts with QR, default plan, expiry rule, exchange note; change a user's plan | `app/dashboard/admin/plans`, `admin/users/[id]` |
| ☑ Default plan for new users (once), plan expiry job with warnings, allowances (deep, runs/day, storage) | `lib/plans`, `lib/jobs/functions.ts` |
| ☑ Tests: concurrent double-approve credits once; reversal; reject/needs-info; IDOR; default plan once; expiry | `tests/integration/payments.test.ts`, `lib/plans/plans.test.ts` |

## Phase 10 — God's Eye admin ☑ (DB/E2E verification pending)
| Item | Where |
|---|---|
| ☑ Overview: KPIs (active 7/30 d, content, BYOK share, pending payments, failed jobs, keys), charts, live filterable activity feed | `app/dashboard/admin/page.tsx`, `lib/admin/stats.ts`, `components/admin/bar-chart.tsx` |
| ☑ Users: plan, credits and key-source columns, status filter, sorting, CSV export; owner approves write-mode requests | `app/dashboard/admin/users/*` |
| ☑ User detail: tracking, documents (audited view), projects/CVs/statements/drafts, payments, plan change, sections nav | `admin/users/[id]`, `lib/admin/user-data.ts`, `app/api/admin/*` |
| ☑ Impersonation: read-only by default, owner-approved write mode, signed cookie, proxy enforcement, banner, audit under the admin | `lib/admin/impersonation.ts`, `lib/security/view-as.ts`, `proxy.ts`, `lib/auth/guards.ts` |
| ☑ AI logs: search, request detail (audited), error dashboard | `app/dashboard/admin/ai/logs/*`, `lib/admin/ai-logs.ts` |
| ☑ System: health, runs, failed jobs with Retry, versions/migrations, owner danger zone (fresh 2FA) | `app/dashboard/admin/system/*`, `lib/admin/system.ts` |
| ☑ Fix: master-key rotation covers mailbox tokens and the Microsoft secret | `lib/ai/rotate.ts` |
| ☑ Tests: view-as cookie signing/tampering, write methods, impersonation policy; E2E admin pages 404 for users and forged cookie ignored | `lib/security/view-as.test.ts`, `e2e/` |

## Phase 11 — Automation & hardening ☑ (DB/E2E verification pending)
| Item | Where |
|---|---|
| ☑ Scheduler: Inngest crons or in-process timer with advisory locks | `lib/automation/schedule.ts`, `instrumentation.ts`, `lib/jobs/*` |
| ☑ Reminders at 08:00 local (offsets, follow-ups, email copies, idempotent) | `lib/automation/reminders.ts` |
| ☑ Auto-recommendations (slots, kinds, hint, daily credit cap, plan allowance, auto-pause) | `lib/automation/recommendations.ts`, Settings → Notifications |
| ☑ Retention (AI bodies, notifications, sessions, rate limits, drafts, exports, owner-set audit retention) and alerts (budget 80%, failed jobs, low credits) | `lib/automation/maintenance.ts`, Admin → Audit log |
| ☑ Export my data as ZIP (background, 24 h) | `lib/account/export-zip.ts`, Settings → Data and privacy |
| ☑ Global search (Ctrl+K) | `lib/search`, `components/search/command-palette.tsx` |
| ☑ CSV import with mapping, preview, dedup and report; ORCID/DOI publication import | `lib/import`, `app/dashboard/import`, `lib/profile/publications-import.ts` |
| ☑ Plan expiry on the deadlines page and calendar | `lib/deadlines` |
| ☑ Nightly `pg_dump` service and `ops` profile in compose | `workers/backup`, `docker-compose.yml` |
| ☑ IDOR suite for every resource; §8 checklist reviewed (fresh 2FA, rate limits, headers) | `tests/integration/idor.test.ts` |
| ☑ Tests: time zones, CSV parsing/mapping, publication parsing; E2E search, import, automation settings | `lib/automation`, `lib/import`, `lib/profile`, `e2e/` |
| ☐ Lighthouse ≥ 95 and performance timings: measure on the deployed site (needs a running database) | — |

## Phase 12 — Handover ☑
README (features, both deploy paths, recovery), `docs/RUNBOOK.md` (operations), `docs/USER_GUIDE.md` (users),
`.env.example` complete. Still to do on a real deployment: run the full DB and E2E suites, Lighthouse, and a
clean-machine install following the README.

