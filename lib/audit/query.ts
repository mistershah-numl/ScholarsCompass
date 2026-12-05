import { and, desc, eq, gte, ilike, lt, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { auditEvents, users } from "@/lib/db/schema";

export type AuditFilter = {
  /** Events done by or done to this user. */
  userId?: string;
  /** Action prefix, e.g. "key." or "user.banned". */
  action?: string;
  /** Free text over actor email, action and target id. */
  q?: string;
  from?: Date;
  to?: Date;
};

const escapeLike = (v: string) => v.replace(/[%_\\]/g, "\\$&");

function where(filter: AuditFilter): SQL | undefined {
  const c: SQL[] = [];
  if (filter.userId) {
    c.push(or(eq(auditEvents.actorId, filter.userId), and(eq(auditEvents.targetType, "user"), eq(auditEvents.targetId, filter.userId)))!);
  }
  if (filter.action) c.push(ilike(auditEvents.action, `${escapeLike(filter.action)}%`));
  if (filter.q) {
    const like = `%${escapeLike(filter.q)}%`;
    c.push(or(ilike(auditEvents.actorEmail, like), ilike(auditEvents.action, like), ilike(auditEvents.targetId, like))!);
  }
  if (filter.from) c.push(gte(auditEvents.createdAt, filter.from));
  if (filter.to) c.push(lt(auditEvents.createdAt, filter.to));
  return c.length ? and(...c) : undefined;
}

/** Audit events, newest first, with the target user's email when the target is a user. */
export async function listAudit(filter: AuditFilter, { limit = 50, offset = 0 } = {}) {
  const w = where(filter);
  const [rows, [count]] = await Promise.all([
    db
      .select({
        id: auditEvents.id,
        createdAt: auditEvents.createdAt,
        actorId: auditEvents.actorId,
        actorEmail: auditEvents.actorEmail,
        actorRole: auditEvents.actorRole,
        action: auditEvents.action,
        targetType: auditEvents.targetType,
        targetId: auditEvents.targetId,
        targetEmail: users.email,
        diff: auditEvents.diff,
        ip: auditEvents.ip,
        userAgent: auditEvents.userAgent,
      })
      .from(auditEvents)
      .leftJoin(users, and(eq(auditEvents.targetType, "user"), eq(sql`${auditEvents.targetId}::text`, sql`${users.id}::text`)))
      .where(w)
      .orderBy(desc(auditEvents.createdAt), desc(auditEvents.id))
      .limit(limit)
      .offset(offset),
    db.select({ n: sql<number>`count(*)::int` }).from(auditEvents).where(w),
  ]);
  return { rows, total: count?.n ?? 0 };
}

export type AuditRow = Awaited<ReturnType<typeof listAudit>>["rows"][number];

/** Short, safe description of an event's diff for tables. Never contains secrets (they are never audited). */
export function summarizeDiff(diff: unknown): string {
  if (!diff || typeof diff !== "object") return "";
  const parts: string[] = [];
  for (const [k, v] of Object.entries(diff as Record<string, unknown>)) {
    if (v && typeof v === "object" && "from" in v && "to" in v) parts.push(`${k}: ${String((v as { from: unknown }).from)} → ${String((v as { to: unknown }).to)}`);
    else if (v === null || ["string", "number", "boolean"].includes(typeof v)) parts.push(`${k}: ${String(v)}`);
    else parts.push(`${k}: ${JSON.stringify(v).slice(0, 80)}`);
  }
  return parts.join(" · ").slice(0, 300);
}
