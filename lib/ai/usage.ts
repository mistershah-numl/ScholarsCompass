import { and, desc, eq, gte, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { aiLogs, aiUsage, apiKeys, users } from "@/lib/db/schema";
import type { KeySource } from "./constants";
import { startOfUtcDay, startOfUtcMonth } from "./pricing";

export type UsageRecord = {
  requestId: string;
  userId: string | null;
  feature: string;
  provider: string;
  model: string;
  keySource: KeySource;
  keyId: string | null;
  tokensIn: number;
  tokensOut: number;
  estCostUsd: number | null;
  latencyMs: number;
  status: "ok" | "error";
  errorCode?: string | null;
  errorMessage?: string | null;
};

export async function recordUsage(record: UsageRecord, body?: { prompt: unknown; response: unknown; toolCalls?: unknown }): Promise<void> {
  await db.insert(aiUsage).values({
    ...record,
    errorCode: record.errorCode ?? null,
    errorMessage: record.errorMessage?.slice(0, 500) ?? null,
  });
  if (record.keyId && record.status === "ok") {
    await db.update(apiKeys).set({ lastUsedAt: new Date() }).where(eq(apiKeys.id, record.keyId));
  }
  if (body) {
    await db.insert(aiLogs).values({ requestId: record.requestId, prompt: body.prompt, response: body.response, toolCalls: body.toolCalls ?? null });
  }
}

/** Estimated platform-key spend this UTC month. */
export async function platformMonthSpend(now = new Date()): Promise<number> {
  const [row] = await db
    .select({ spend: sql<string>`coalesce(sum(${aiUsage.estCostUsd}), 0)` })
    .from(aiUsage)
    .where(and(eq(aiUsage.keySource, "platform"), gte(aiUsage.createdAt, startOfUtcMonth(now))));
  return Number(row?.spend ?? 0);
}

/** A user's platform-key usage today (UTC): spend and request count. */
export async function userDailyPlatformUsage(userId: string, now = new Date()): Promise<{ spend: number; requests: number }> {
  const [row] = await db
    .select({ spend: sql<string>`coalesce(sum(${aiUsage.estCostUsd}), 0)`, requests: sql<number>`count(*)::int` })
    .from(aiUsage)
    .where(and(eq(aiUsage.userId, userId), eq(aiUsage.keySource, "platform"), gte(aiUsage.createdAt, startOfUtcDay(now))));
  return { spend: Number(row?.spend ?? 0), requests: row?.requests ?? 0 };
}

export type UsageFilter = { userId?: string; keySource?: KeySource; keyId?: string; status?: "ok" | "error"; feature?: string };

export async function listUsage(filter: UsageFilter, { limit = 50, offset = 0 } = {}) {
  const conditions: SQL[] = [];
  if (filter.userId) conditions.push(eq(aiUsage.userId, filter.userId));
  if (filter.keySource) conditions.push(eq(aiUsage.keySource, filter.keySource));
  if (filter.keyId) conditions.push(eq(aiUsage.keyId, filter.keyId));
  if (filter.status) conditions.push(eq(aiUsage.status, filter.status));
  if (filter.feature) conditions.push(eq(aiUsage.feature, filter.feature));
  const where = conditions.length ? and(...conditions) : undefined;
  const [rows, [count]] = await Promise.all([
    db
      .select({
        id: aiUsage.id,
        requestId: aiUsage.requestId,
        createdAt: aiUsage.createdAt,
        userId: aiUsage.userId,
        userEmail: users.email,
        feature: aiUsage.feature,
        provider: aiUsage.provider,
        model: aiUsage.model,
        keySource: aiUsage.keySource,
        keyId: aiUsage.keyId,
        tokensIn: aiUsage.tokensIn,
        tokensOut: aiUsage.tokensOut,
        estCostUsd: aiUsage.estCostUsd,
        latencyMs: aiUsage.latencyMs,
        status: aiUsage.status,
        errorCode: aiUsage.errorCode,
        errorMessage: aiUsage.errorMessage,
      })
      .from(aiUsage)
      .leftJoin(users, eq(users.id, aiUsage.userId))
      .where(where)
      .orderBy(desc(aiUsage.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ n: sql<number>`count(*)::int` }).from(aiUsage).where(where),
  ]);
  return { rows, total: count?.n ?? 0 };
}

export type UsageRow = Awaited<ReturnType<typeof listUsage>>["rows"][number];
