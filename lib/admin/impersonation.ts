import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { impersonations, userRoles, users } from "@/lib/db/schema";
import { getEnv } from "@/lib/env";
import { notify } from "@/lib/notifications";
import { VIEW_AS_COOKIE, VIEW_AS_MAX_MINUTES, signViewAs, verifyViewAs } from "@/lib/security/view-as";

/**
 * Impersonation ("view as", BP §5.2). Read-only by default: the proxy rejects
 * every write while the cookie says `ro`. Write mode needs the owner's approval.
 * Every start, stop and approval is audited under the admin's identity.
 */

export type Impersonation = typeof impersonations.$inferSelect;
const COOKIE_OPTS = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: VIEW_AS_MAX_MINUTES * 60 } as const;

export async function startImpersonation(adminId: string, targetId: string, reason: string): Promise<Impersonation> {
  await db.update(impersonations).set({ endedAt: new Date() }).where(and(eq(impersonations.adminId, adminId), isNull(impersonations.endedAt)));
  const [row] = await db.insert(impersonations).values({ adminId, targetId, reason }).returning();
  (await cookies()).set(VIEW_AS_COOKIE, await signViewAs(row.id, "ro", getEnv().AUTH_SECRET), COOKIE_OPTS);
  return row;
}

/** The active impersonation for this admin's cookie, or null (expired, ended, forged, someone else's). */
export async function activeImpersonation(adminId: string): Promise<(Impersonation & { cookieMode: "ro" | "rw" }) | null> {
  const parsed = await verifyViewAs((await cookies()).get(VIEW_AS_COOKIE)?.value, getEnv().AUTH_SECRET);
  if (!parsed) return null;
  const [row] = await db.select().from(impersonations).where(and(eq(impersonations.id, parsed.id), eq(impersonations.adminId, adminId), isNull(impersonations.endedAt))).limit(1);
  if (!row) return null;
  if (Date.now() - row.startedAt.getTime() > VIEW_AS_MAX_MINUTES * 60_000) {
    await db.update(impersonations).set({ endedAt: new Date() }).where(eq(impersonations.id, row.id));
    return null;
  }
  // The cookie can only narrow what the database allows.
  return { ...row, cookieMode: parsed.mode === "rw" && row.writeMode ? "rw" : "ro" };
}

export async function stopImpersonation(adminId: string): Promise<Impersonation | null> {
  const parsed = await verifyViewAs((await cookies()).get(VIEW_AS_COOKIE)?.value, getEnv().AUTH_SECRET);
  (await cookies()).delete(VIEW_AS_COOKIE);
  if (!parsed) return null;
  const [row] = await db.update(impersonations).set({ endedAt: new Date() }).where(and(eq(impersonations.id, parsed.id), eq(impersonations.adminId, adminId), isNull(impersonations.endedAt))).returning();
  return row ?? null;
}

/** Re-issue the cookie from the database state (after the owner approves write mode). */
export async function refreshImpersonationCookie(adminId: string): Promise<"ro" | "rw" | null> {
  const active = await activeImpersonation(adminId);
  if (!active) return null;
  const mode = active.writeMode ? "rw" : "ro";
  (await cookies()).set(VIEW_AS_COOKIE, await signViewAs(active.id, mode, getEnv().AUTH_SECRET), COOKIE_OPTS);
  return mode;
}

export async function requestWriteMode(adminId: string, id: string, isOwner: boolean): Promise<"approved" | "requested" | null> {
  const [row] = await db.select().from(impersonations).where(and(eq(impersonations.id, id), eq(impersonations.adminId, adminId), isNull(impersonations.endedAt))).limit(1);
  if (!row) return null;
  if (isOwner) {
    await db.update(impersonations).set({ writeRequested: true, writeMode: true, writeApprovedBy: adminId }).where(eq(impersonations.id, id));
    return "approved";
  }
  await db.update(impersonations).set({ writeRequested: true }).where(eq(impersonations.id, id));
  const [owner] = await db.select({ id: userRoles.userId }).from(userRoles).where(eq(userRoles.role, "owner")).limit(1);
  if (owner) await notify(owner.id, { kind: "admin.write_mode", title: "An administrator asks for write mode while viewing as a user", body: row.reason, link: "/dashboard/admin/users?approvals=1" });
  return "requested";
}

export async function approveWriteMode(ownerId: string, id: string): Promise<Impersonation | null> {
  const [row] = await db
    .update(impersonations)
    .set({ writeMode: true, writeApprovedBy: ownerId })
    .where(and(eq(impersonations.id, id), eq(impersonations.writeRequested, true), isNull(impersonations.endedAt)))
    .returning();
  if (row) await notify(row.adminId, { kind: "admin.write_mode", title: "Write mode approved", body: "Click “Apply write mode” in the banner.", link: "/dashboard" });
  return row ?? null;
}

export async function pendingWriteRequests() {
  return db
    .select({ id: impersonations.id, reason: impersonations.reason, startedAt: impersonations.startedAt, adminId: impersonations.adminId, targetId: impersonations.targetId })
    .from(impersonations)
    .where(and(eq(impersonations.writeRequested, true), eq(impersonations.writeMode, false), isNull(impersonations.endedAt)));
}

export async function userBrief(id: string) {
  const [u] = await db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(eq(users.id, id)).limit(1);
  return u ?? null;
}
