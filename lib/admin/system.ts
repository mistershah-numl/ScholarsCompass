import "server-only";
import { desc, eq, isNotNull, sql } from "drizzle-orm";
import journal from "@/drizzle/meta/_journal.json";
import pkg from "@/package.json";
import { db } from "@/lib/db";
import { cvVersions, cvs, documents, mailboxConnections, researchRuns, users } from "@/lib/db/schema";
import { isEmailConfigured } from "@/lib/email";
import { jobsEnabled } from "@/lib/jobs/client";
import { checkLatexWorker } from "@/lib/latex/health";
import { headlessHealth } from "@/lib/net/headless";
import type { AppSettings } from "@/lib/settings";
import { checkStorage, type ServiceHealth } from "@/lib/storage";

/** Jobs and system (BP §5.7): health, recent job runs with retry, versions, migrations. */

export type HealthRow = { name: string } & ServiceHealth;

export async function healthChecks(settings: AppSettings): Promise<HealthRow[]> {
  const started = Date.now();
  let dbRow: HealthRow;
  try {
    await db.execute(sql`select 1`);
    dbRow = { name: "Database", status: "ok", message: "Connected.", latencyMs: Date.now() - started };
  } catch {
    dbRow = { name: "Database", status: "error", message: "The database did not answer.", latencyMs: Date.now() - started };
  }
  const [storage, latex, browser] = await Promise.all([checkStorage(), checkLatexWorker(), headlessHealth()]);
  return [
    dbRow,
    { name: "File storage", ...storage },
    { name: "Background jobs", status: jobsEnabled() ? "ok" : "not_configured", message: jobsEnabled() ? "Inngest is configured; crons and durable runs are on." : "No Inngest: runs work in-process, but daily and weekly jobs don't run." },
    { name: "LaTeX worker", ...latex },
    { name: "Browser worker", status: browser === "ok" ? "ok" : browser === "down" ? "error" : "not_configured", message: browser === "ok" ? "Reachable." : browser === "down" ? "Configured but not answering." : "Not set up (FETCH_WORKER_URL)." },
    { name: "Email", status: isEmailConfigured(settings.email) ? "ok" : "not_configured", message: isEmailConfigured(settings.email) ? `Provider: ${settings.email.provider}. Send a test from Site settings.` : "Not set up: password resets can't be emailed." },
  ];
}

export async function recentJobs() {
  const since = new Date(Date.now() - 14 * 86_400_000);
  const [runs, docs, compiles, mailboxes] = await Promise.all([
    db
      .select({ id: researchRuns.id, kind: researchRuns.kind, mode: researchRuns.mode, status: researchRuns.status, error: researchRuns.error, createdAt: researchRuns.createdAt, finishedAt: researchRuns.finishedAt, email: users.email })
      .from(researchRuns)
      .leftJoin(users, eq(users.id, researchRuns.userId))
      .orderBy(desc(researchRuns.createdAt))
      .limit(30),
    db.select({ id: documents.id, name: documents.name, reason: documents.statusReason, updatedAt: documents.updatedAt, email: users.email }).from(documents).innerJoin(users, eq(users.id, documents.userId)).where(sql`${documents.status} = 'failed' and ${documents.updatedAt} >= ${since.toISOString()}::timestamptz`).orderBy(desc(documents.updatedAt)).limit(30),
    db
      .select({ id: cvVersions.id, number: cvVersions.number, cvName: cvs.name, error: cvVersions.compileError, createdAt: cvVersions.createdAt, email: users.email })
      .from(cvVersions)
      .innerJoin(cvs, eq(cvs.id, cvVersions.cvId))
      .innerJoin(users, eq(users.id, cvVersions.userId))
      .where(sql`${cvVersions.compileStatus} = 'failed' and ${cvVersions.createdAt} >= ${since.toISOString()}::timestamptz`)
      .orderBy(desc(cvVersions.createdAt))
      .limit(30),
    db.select({ id: mailboxConnections.id, label: mailboxConnections.label, error: mailboxConnections.lastError, status: mailboxConnections.status, updatedAt: mailboxConnections.updatedAt, email: users.email }).from(mailboxConnections).innerJoin(users, eq(users.id, mailboxConnections.userId)).where(isNotNull(mailboxConnections.lastError)).orderBy(desc(mailboxConnections.updatedAt)).limit(30),
  ]);
  return { runs, docs, compiles, mailboxes };
}

export async function versions(settings: AppSettings) {
  let applied: number | null = null;
  try {
    const r = await db.execute<{ n: string }>(sql`select count(*)::int as n from drizzle.__drizzle_migrations`);
    applied = Number(r.rows[0]?.n ?? 0);
  } catch {
    applied = null;
  }
  const expected = journal.entries.length;
  return {
    app: pkg.version,
    commit: process.env.GIT_COMMIT_SHA || process.env.VERCEL_GIT_COMMIT_SHA || process.env.SOURCE_COMMIT || null,
    settingsVersion: settings.version,
    migrations: { applied, expected, latest: journal.entries[journal.entries.length - 1]?.tag ?? null },
  };
}

