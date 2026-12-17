import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { sweepStaleDocuments } from "@/lib/documents/process";
import { logger } from "@/lib/logger";
import { connectionsDueForSync, driveSyncInline, requestSync, sweepStaleSyncs } from "@/lib/mailbox/sync";
import { recheckSavedOpportunities } from "@/lib/opportunities/link-check";
import { runPlanExpiry } from "@/lib/plans";
import { reverifySavedProfessors } from "@/lib/professors/recheck";
import { sweepStaleRuns } from "@/lib/research/runs";
import { runAlerts, runRetention } from "./maintenance";
import { runAutoRecommendations } from "./recommendations";
import { runReminders } from "./reminders";

/**
 * Scheduled work in one place, called by Inngest crons or, without Inngest, by the
 * in-process timer below. A Postgres advisory lock makes sure only one server
 * instance runs each task at a time.
 */

/**
 * A transaction-level advisory lock, held by one open transaction for the task's duration.
 * Session-level locks are unsafe through a connection pooler (PgBouncer / Neon pooled URLs):
 * lock and unlock can land on different server connections, leaving a lock held forever.
 */
async function withLock(id: number, name: string, fn: () => Promise<unknown>): Promise<void> {
  await db.transaction(async (tx) => {
    const r = await tx.execute<{ ok: boolean }>(sql`select pg_try_advisory_xact_lock(${id}) as ok`);
    if (!r.rows[0]?.ok) return;
    try {
      const out = await fn();
      logger.info({ task: name, out }, "scheduled task done");
    } catch (error) {
      logger.error({ err: error, task: name }, "scheduled task failed");
    }
  });
}

export async function runHourly(now = new Date()): Promise<void> {
  await withLock(81_001, "reminders", () => runReminders(now));
  await withLock(81_002, "auto-recommendations", () => runAutoRecommendations(now));
}

export async function runDaily(now = new Date()): Promise<void> {
  await withLock(81_003, "retention", () => runRetention(now));
  await withLock(81_004, "alerts", () => runAlerts(now));
  await withLock(81_005, "plan-expiry", () => runPlanExpiry(now));
}

/** What Inngest crons do when Inngest is not configured: daily mailbox syncs and the weekly (Monday) re-checks. */
export async function runInProcessExtras(now = new Date()): Promise<void> {
  await withLock(81_007, "mailbox-sync", async () => {
    await sweepStaleSyncs();
    for (const c of await connectionsDueForSync()) if (await requestSync(c.userId, c.id)) await driveSyncInline(c.id);
  });
  if (now.getUTCDay() === 1) {
    await withLock(81_008, "weekly-rechecks", async () => {
      for (let i = 0; i < 50; i++) if (!(await reverifySavedProfessors({ limit: 25 })).more) break;
      for (let i = 0; i < 50; i++) if (!(await recheckSavedOpportunities({ limit: 25 })).more) break;
    });
  }
}

export async function runSweeps(): Promise<void> {
  await withLock(81_006, "sweeps", async () => {
    await sweepStaleRuns();
    await sweepStaleDocuments();
  });
}

let started = false;

/**
 * Without Inngest (self-host without the jobs service, local dev), run the schedule
 * in this process: hourly work at minute 5, daily work at 03:30 UTC, sweeps every 15
 * minutes. Serverless platforms should use Inngest instead (README).
 */
export function startInProcessScheduler(): void {
  if (started) return;
  started = true;
  let lastHour = -1;
  let lastDay = "";
  let lastSweep = 0;
  const tick = async () => {
    const now = new Date();
    try {
      if (now.getUTCMinutes() >= 5 && now.getUTCHours() !== lastHour) {
        lastHour = now.getUTCHours();
        await runHourly(now);
      }
      const day = now.toISOString().slice(0, 10);
      if (day !== lastDay && (now.getUTCHours() > 3 || (now.getUTCHours() === 3 && now.getUTCMinutes() >= 30))) {
        lastDay = day;
        await runDaily(now);
        await runInProcessExtras(now);
      }
      if (Date.now() - lastSweep > 15 * 60_000) {
        lastSweep = Date.now();
        await runSweeps();
      }
    } catch (error) {
      logger.error({ err: error }, "in-process scheduler tick failed");
    }
  };
  setInterval(() => void tick(), 60_000).unref();
}
