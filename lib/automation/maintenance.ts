import "server-only";
import { and, eq, gte, inArray, isNotNull, lt, sql } from "drizzle-orm";
import { monthKey } from "@/lib/ai/pricing";
import { parseAiSettings } from "@/lib/ai/settings";
import { platformMonthSpend } from "@/lib/ai/usage";
import { db } from "@/lib/db";
import { aiLogs, creditBalances, creditLedger, cvVersions, dataExports, documents, impersonations, mailboxConnections, notifications, paymentRequests, rateLimits, researchRuns, sessions } from "@/lib/db/schema";
import { logger } from "@/lib/logger";
import { notify, notifyAdmins } from "@/lib/notifications";
import { readSettingsFresh, updateSettings } from "@/lib/settings";
import { deleteObject } from "@/lib/storage";

/**
 * Daily housekeeping (BP Phase 11): retention purges and alerts. Every step is
 * idempotent and safe to run twice.
 */

const DAY = 86_400_000;

export async function runRetention(now = new Date()): Promise<Record<string, number>> {
  const settings = await readSettingsFresh();
  const ai = parseAiSettings(settings.ai);
  const out: Record<string, number> = {};
  // AI prompt/response bodies (BP §5.4). Metadata in ai_usage is kept.
  out.aiLogs = (await db.delete(aiLogs).where(lt(aiLogs.createdAt, new Date(now.getTime() - ai.logRetentionDays * DAY))).returning({ id: aiLogs.requestId })).length;
  // Notifications are kept 90 days (SPEC §N.3).
  out.notifications = (await db.delete(notifications).where(lt(notifications.createdAt, new Date(now.getTime() - 90 * DAY))).returning({ id: notifications.id })).length;
  out.sessions = (await db.delete(sessions).where(lt(sessions.expiresAt, now)).returning({ id: sessions.id })).length;
  out.rateLimits = (await db.delete(rateLimits).where(lt(rateLimits.windowStart, new Date(now.getTime() - 2 * DAY))).returning({ key: rateLimits.key })).length;
  // Payment requests the user started but never submitted.
  out.paymentDrafts = (await db.delete(paymentRequests).where(and(eq(paymentRequests.status, "draft"), lt(paymentRequests.createdAt, new Date(now.getTime() - 30 * DAY)))).returning({ id: paymentRequests.id })).length;
  out.impersonations = (await db.delete(impersonations).where(and(isNotNull(impersonations.endedAt), lt(impersonations.startedAt, new Date(now.getTime() - 365 * DAY)))).returning({ id: impersonations.id })).length;
  // Expired data exports: the file goes, the row stays as history.
  const expired = await db.select({ id: dataExports.id, key: dataExports.storageKey }).from(dataExports).where(and(isNotNull(dataExports.storageKey), lt(dataExports.expiresAt, now)));
  for (const e of expired) {
    await deleteObject(e.key!).catch(() => undefined);
    await db.update(dataExports).set({ storageKey: null }).where(eq(dataExports.id, e.id));
  }
  out.exports = expired.length;
  // Audit events: only if the owner set a retention period (BP §5.8). The DB trigger allows it only with the purge flag.
  if (settings.auditRetentionDays) {
    const cutoff = new Date(now.getTime() - settings.auditRetentionDays * DAY);
    out.audit = await db.transaction(async (tx) => {
      await tx.execute(sql`set local scholar_compass.audit_purge = 'on'`);
      const r = await tx.execute(sql`delete from audit_events where created_at < ${cutoff.toISOString()}::timestamptz`);
      return Number((r as { rowCount?: number | null }).rowCount ?? 0);
    });
  }
  return out;
}

/** Budget at 80% (warning) and a failed-job digest for admins; low-credit notices for users (SPEC §N.3). */
export async function runAlerts(now = new Date()): Promise<void> {
  const settings = await readSettingsFresh();
  const ai = parseAiSettings(settings.ai);
  const month = monthKey(now);
  if (ai.platformMonthlyBudgetUsd && ai.budgetWarnMonth !== month) {
    const spent = await platformMonthSpend(now);
    if (spent >= ai.platformMonthlyBudgetUsd * 0.8 && spent < ai.platformMonthlyBudgetUsd) {
      await updateSettings({ ai: { ...ai, budgetWarnMonth: month } }, null, {}, "ai.budget_warning");
      await notifyAdmins({ kind: "budget_warning", title: "Platform AI spend is at 80% of the budget", body: `$${spent.toFixed(2)} of $${ai.platformMonthlyBudgetUsd.toFixed(2)} this month.`, link: "/dashboard/admin/ai/policy" });
    }
  }

  const since = new Date(now.getTime() - DAY);
  const [[runs], [docs], [cvs], [mail]] = await Promise.all([
    db.select({ n: sql<number>`count(*)::int` }).from(researchRuns).where(and(eq(researchRuns.status, "failed"), gte(researchRuns.createdAt, since))),
    db.select({ n: sql<number>`count(*)::int` }).from(documents).where(and(eq(documents.status, "failed"), gte(documents.updatedAt, since))),
    db.select({ n: sql<number>`count(*)::int` }).from(cvVersions).where(and(eq(cvVersions.compileStatus, "failed"), gte(cvVersions.createdAt, since))),
    db.select({ n: sql<number>`count(*)::int` }).from(mailboxConnections).where(and(eq(mailboxConnections.status, "error"), gte(mailboxConnections.updatedAt, since))),
  ]);
  const failed = (runs?.n ?? 0) + (docs?.n ?? 0) + (cvs?.n ?? 0) + (mail?.n ?? 0);
  if (failed >= 5) {
    await notifyAdmins({ kind: "jobs_failed", title: `${failed} background jobs failed in the last 24 hours`, body: `Searches ${runs?.n ?? 0}, documents ${docs?.n ?? 0}, CV compiles ${cvs?.n ?? 0}, mailboxes ${mail?.n ?? 0}.`, link: "/dashboard/admin/system" });
  }

  // Low credits: below 10% of the last grant, at most once a week per user and pool.
  const lastGrants = await db
    .select({ userId: creditLedger.userId, pool: creditLedger.pool, amount: sql<string>`(array_agg(${creditLedger.delta} order by ${creditLedger.createdAt} desc))[1]` })
    .from(creditLedger)
    .where(inArray(creditLedger.reason, ["plan_purchase", "starter", "admin_adjustment"]))
    .groupBy(creditLedger.userId, creditLedger.pool);
  for (const g of lastGrants) {
    const grant = Number(g.amount);
    if (grant <= 0) continue;
    const [b] = await db.select({ balance: creditBalances.balance }).from(creditBalances).where(and(eq(creditBalances.userId, g.userId), eq(creditBalances.pool, g.pool)));
    if (!b || Number(b.balance) >= grant * 0.1) continue;
    const [recent] = await db
      .select({ id: notifications.id })
      .from(notifications)
      .where(and(eq(notifications.userId, g.userId), eq(notifications.kind, `credits.low.${g.pool}`), gte(notifications.createdAt, new Date(now.getTime() - 7 * DAY))))
      .limit(1);
    if (recent) continue;
    await notify(g.userId, { kind: `credits.low.${g.pool}`, title: `You are low on ${g.pool === "coach" ? "Coach" : "general"} credits`, body: `${Number(b.balance)} left. Choose a plan, or add your own API key.`, link: "/dashboard/plans" }).catch((error) => logger.warn({ err: error }, "low-credit notice failed"));
  }
}
