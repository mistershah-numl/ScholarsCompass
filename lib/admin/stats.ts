import "server-only";
import { and, eq, gte, isNotNull, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { aiUsage, cvVersions, documents, mailboxConnections, paymentRequests, professors, projects, researchRuns, savedOpportunities, users } from "@/lib/db/schema";

/** God's Eye overview numbers and series (BP §5.1). All aggregate; no personal data. */

const DAY = 86_400_000;
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

export async function overviewStats(now = new Date()) {
  const d7 = new Date(now.getTime() - 7 * DAY);
  const d30 = new Date(now.getTime() - 30 * DAY);
  const d1 = new Date(now.getTime() - DAY);
  const [[active], [content], [byok], [pending], failed] = await Promise.all([
    db
      .select({
        week: sql<number>`count(*) filter (where ${users.lastActiveAt} >= ${d7.toISOString()}::timestamptz)::int`,
        month: sql<number>`count(*) filter (where ${users.lastActiveAt} >= ${d30.toISOString()}::timestamptz)::int`,
        signups30: sql<number>`count(*) filter (where ${users.createdAt} >= ${d30.toISOString()}::timestamptz)::int`,
      })
      .from(users),
    db
      .select({
        saved: sql<number>`(select count(*) from ${savedOpportunities})::int`,
        professors: sql<number>`(select count(*) from ${professors} where ${professors.visibility} = 'catalog' and ${professors.mergedInto} is null)::int`,
        projects: sql<number>`(select count(*) from ${projects})::int`,
        cvs: sql<number>`(select count(*) from ${cvVersions} where ${cvVersions.compileStatus} = 'ok')::int`,
        documents: sql<number>`(select count(*) from ${documents})::int`,
      })
      .from(sql`(select 1) as one`),
    db
      .select({ total: sql<number>`count(*)::int`, user: sql<number>`count(*) filter (where ${aiUsage.keySource} = 'user')::int` })
      .from(aiUsage)
      .where(gte(aiUsage.createdAt, d30)),
    db.select({ n: sql<number>`count(*)::int` }).from(paymentRequests).where(eq(paymentRequests.status, "pending")),
    Promise.all([
      db.select({ n: sql<number>`count(*)::int` }).from(researchRuns).where(and(eq(researchRuns.status, "failed"), gte(researchRuns.createdAt, d1))),
      db.select({ n: sql<number>`count(*)::int` }).from(documents).where(and(eq(documents.status, "failed"), gte(documents.updatedAt, d1))),
      db.select({ n: sql<number>`count(*)::int` }).from(cvVersions).where(and(eq(cvVersions.compileStatus, "failed"), gte(cvVersions.createdAt, d1))),
      db.select({ n: sql<number>`count(*)::int` }).from(mailboxConnections).where(and(isNotNull(mailboxConnections.lastError), gte(mailboxConnections.updatedAt, d1))),
    ]).then((r) => r.reduce((n, [x]) => n + Number(x?.n ?? 0), 0)),
  ]);
  return {
    activeWeek: active?.week ?? 0,
    activeMonth: active?.month ?? 0,
    signups30: active?.signups30 ?? 0,
    ...content,
    byokShare: byok && byok.total ? Math.round((byok.user / byok.total) * 100) : null,
    pendingPayments: pending?.n ?? 0,
    failedJobs24h: failed,
  };
}

/** Platform-key AI spend per day for the last 30 days, and spend by provider. */
export async function spendSeries(now = new Date()) {
  const from = new Date(now.getTime() - 29 * DAY);
  const rows = await db
    .select({ day: sql<string>`to_char(${aiUsage.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`, provider: aiUsage.provider, usd: sql<string>`coalesce(sum(${aiUsage.estCostUsd}), 0)` })
    .from(aiUsage)
    .where(and(gte(aiUsage.createdAt, new Date(isoDay(from))), eq(aiUsage.keySource, "platform")))
    .groupBy(sql`1`, aiUsage.provider);
  const days = Array.from({ length: 30 }, (_, i) => isoDay(new Date(from.getTime() + i * DAY)));
  const perDay = days.map((d) => ({ label: d.slice(5), value: rows.filter((r) => r.day === d).reduce((s, r) => s + Number(r.usd), 0) }));
  const byProvider = new Map<string, number>();
  for (const r of rows) byProvider.set(r.provider, (byProvider.get(r.provider) ?? 0) + Number(r.usd));
  return { perDay, byProvider: [...byProvider.entries()].sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value })) };
}

export async function requestsPerFeature(now = new Date()) {
  const rows = await db
    .select({ feature: aiUsage.feature, n: sql<number>`count(*)::int` })
    .from(aiUsage)
    .where(gte(aiUsage.createdAt, new Date(now.getTime() - 30 * DAY)))
    .groupBy(aiUsage.feature)
    .orderBy(sql`2 desc`);
  return rows.map((r) => ({ label: r.feature, value: r.n }));
}

export async function signupsPerWeek(now = new Date(), weeks = 12) {
  const from = new Date(now.getTime() - weeks * 7 * DAY);
  const rows = await db
    .select({ week: sql<string>`to_char(date_trunc('week', ${users.createdAt} at time zone 'UTC'), 'YYYY-MM-DD')`, n: sql<number>`count(*)::int` })
    .from(users)
    .where(gte(users.createdAt, from))
    .groupBy(sql`1`);
  const monday = (d: Date) => {
    const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7));
    return x;
  };
  const start = monday(from);
  return Array.from({ length: weeks + 1 }, (_, i) => {
    const w = isoDay(new Date(start.getTime() + i * 7 * DAY));
    return { label: w.slice(5), value: rows.find((r) => r.week === w)?.n ?? 0, hint: `week of ${w}` };
  });
}

export const FEED_TYPES = [
  ["", "Everything"],
  ["auth.signup", "Signups"],
  ["auth.login", "Sign-ins"],
  ["key.", "API keys"],
  ["payment.", "Payments"],
  ["discovery.", "Opportunity searches"],
  ["professor_discovery.", "Professor searches"],
  ["cv.", "CVs"],
  ["document.", "Documents"],
  ["mailbox.", "Mailboxes"],
  ["admin.", "Admin actions"],
  ["settings.", "Settings"],
] as const;

