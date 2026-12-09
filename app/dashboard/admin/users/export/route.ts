import { and, desc, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import { recordAudit } from "@/lib/audit";
import { auditActor, requireAdmin } from "@/lib/auth/guards";
import { db } from "@/lib/db";
import { userRoles, users } from "@/lib/db/schema";
import { getRequestMeta } from "@/lib/request";

const cell = (v: unknown) => {
  let s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

/** CSV export of the users table (BP §5). Audited. */
export async function GET(request: Request) {
  const ctx = await requireAdmin();
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 100);
  const status = url.searchParams.get("status");
  const parts: SQL[] = [];
  if (q) parts.push(or(ilike(users.email, `%${q.replace(/[%_\\]/g, "\\$&")}%`), ilike(users.name, `%${q.replace(/[%_\\]/g, "\\$&")}%`))!);
  if (status === "active" || status === "suspended" || status === "banned") parts.push(eq(users.status, status));
  const rows = await db
    .select({
      name: users.name,
      email: users.email,
      role: userRoles.role,
      status: users.status,
      plan: sql<string | null>`(select p.name from user_plans up join plans p on p.id = up.plan_id where up.user_id = ${users.id} and up.ended_at is null and (up.ends_at is null or up.ends_at > now()) order by up.starts_at desc limit 1)`,
      general: sql<string>`(select balance from credit_balances where user_id = ${users.id} and pool = 'general')`,
      coach: sql<string>`(select balance from credit_balances where user_id = ${users.id} and pool = 'coach')`,
      lastActiveAt: users.lastActiveAt,
      createdAt: users.createdAt,
    })
    .from(users)
    .leftJoin(userRoles, eq(userRoles.userId, users.id))
    .where(parts.length ? and(...parts) : undefined)
    .orderBy(desc(users.createdAt))
    .limit(50_000);
  await recordAudit({ actor: auditActor(ctx), action: "admin.users_exported", diff: { count: rows.length }, ...(await getRequestMeta()) });
  const header = ["Name", "Email", "Role", "Status", "Plan", "General credits", "Coach credits", "Last active (UTC)", "Joined (UTC)"];
  const lines = rows.map((r) => [r.name, r.email, r.role ?? "user", r.status, r.plan, r.general, r.coach, r.lastActiveAt, r.createdAt].map(cell).join(","));
  return new Response("﻿" + [header.map(cell).join(","), ...lines].join("\r\n"), {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="users-${new Date().toISOString().slice(0, 10)}.csv"`, "cache-control": "no-store" },
  });
}
