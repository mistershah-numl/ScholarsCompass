import "server-only";
import { and, desc, eq, gte, ilike, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { aiLogs, aiUsage, users } from "@/lib/db/schema";

/** AI logs and errors for admins (BP §5.4). Metadata is always kept; bodies only when logging is on. */

export type LogFilters = { email?: string; feature?: string; status?: "ok" | "error"; model?: string; days?: number };

export async function searchLogs(f: LogFilters, page = 1, size = 50) {
  const where: SQL[] = [];
  if (f.email) where.push(ilike(users.email, `%${f.email.replace(/[%_\\]/g, "\\$&")}%`));
  if (f.feature) where.push(eq(aiUsage.feature, f.feature));
  if (f.status) where.push(eq(aiUsage.status, f.status));
  if (f.model) where.push(ilike(aiUsage.model, `%${f.model.replace(/[%_\\]/g, "\\$&")}%`));
  if (f.days) where.push(gte(aiUsage.createdAt, new Date(Date.now() - f.days * 86_400_000)));
  const w = where.length ? and(...where) : undefined;
  const [rows, [count]] = await Promise.all([
    db
      .select({ usage: aiUsage, email: users.email, hasBody: sql<boolean>`${aiLogs.requestId} is not null` })
      .from(aiUsage)
      .leftJoin(users, eq(users.id, aiUsage.userId))
      .leftJoin(aiLogs, eq(aiLogs.requestId, aiUsage.requestId))
      .where(w)
      .orderBy(desc(aiUsage.createdAt))
      .limit(size)
      .offset((page - 1) * size),
    db.select({ n: sql<number>`count(*)::int` }).from(aiUsage).leftJoin(users, eq(users.id, aiUsage.userId)).where(w),
  ]);
  return { rows, total: Number(count?.n ?? 0) };
}

export async function getLog(requestId: string) {
  const [row] = await db
    .select({ usage: aiUsage, email: users.email, log: aiLogs })
    .from(aiUsage)
    .leftJoin(users, eq(users.id, aiUsage.userId))
    .leftJoin(aiLogs, eq(aiLogs.requestId, aiUsage.requestId))
    .where(eq(aiUsage.requestId, requestId))
    .limit(1);
  return row ?? null;
}

/** Top failing features and providers in the last 7 days, with their most common safe error messages. */
export async function errorDashboard(days = 7) {
  const since = new Date(Date.now() - days * 86_400_000);
  const [byFeature, byProvider, messages] = await Promise.all([
    db
      .select({ key: aiUsage.feature, errors: sql<number>`count(*) filter (where ${aiUsage.status} = 'error')::int`, total: sql<number>`count(*)::int` })
      .from(aiUsage)
      .where(gte(aiUsage.createdAt, since))
      .groupBy(aiUsage.feature)
      .orderBy(sql`2 desc`)
      .limit(10),
    db
      .select({ key: aiUsage.provider, errors: sql<number>`count(*) filter (where ${aiUsage.status} = 'error')::int`, total: sql<number>`count(*)::int` })
      .from(aiUsage)
      .where(gte(aiUsage.createdAt, since))
      .groupBy(aiUsage.provider)
      .orderBy(sql`2 desc`)
      .limit(10),
    db
      .select({ message: aiUsage.errorMessage, code: aiUsage.errorCode, n: sql<number>`count(*)::int` })
      .from(aiUsage)
      .where(and(gte(aiUsage.createdAt, since), eq(aiUsage.status, "error")))
      .groupBy(aiUsage.errorMessage, aiUsage.errorCode)
      .orderBy(sql`3 desc`)
      .limit(10),
  ]);
  return { byFeature: byFeature.filter((r) => r.errors > 0), byProvider: byProvider.filter((r) => r.errors > 0), messages };
}
