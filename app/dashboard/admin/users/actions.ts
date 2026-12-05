"use server";

import { eq } from "drizzle-orm";
import { z } from "zod";
import { canAdminister, type UserAdminAction } from "@/lib/admin/user-policy";
import { recordAudit } from "@/lib/audit";
import { auditActor, hasRecentMfa, requireAdmin, type AuthContext } from "@/lib/auth/guards";
import { invalidateUserSessions } from "@/lib/auth/sessions";
import { db } from "@/lib/db";
import { userRoles, users } from "@/lib/db/schema";
import { fail, needsFreshMfa, ok, type ActionResult } from "@/lib/forms/result";
import { getRequestMeta } from "@/lib/request";

const PATH = "/dashboard/admin/users";

/** Re-read the target from the database; never trust role/status sent by the browser. */
async function loadTarget(ctx: AuthContext, userId: unknown, action: UserAdminAction) {
  if (!z.string().uuid().safeParse(userId).success) return { error: "Unknown user." } as const;
  const [target] = await db
    .select({ id: users.id, email: users.email, status: users.status, role: userRoles.role })
    .from(users)
    .leftJoin(userRoles, eq(userRoles.userId, users.id))
    .where(eq(users.id, userId as string));
  if (!target) return { error: "Unknown user." } as const;
  const allowed = canAdminister({ id: ctx.user.id, role: ctx.user.role }, { id: target.id, role: target.role ?? null }, action);
  if (!allowed.ok) return { error: allowed.reason } as const;
  return { target } as const;
}

const statusSchema = z.object({
  userId: z.string().uuid(),
  status: z.enum(["suspended", "banned"]),
  reason: z.string().trim().min(3, "Give a short reason; the user will see it").max(500),
});

export async function restrictUserAction(input: unknown): Promise<ActionResult> {
  const ctx = await requireAdmin({ next: PATH });
  const parsed = statusSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the form.");
  const { userId, status, reason } = parsed.data;
  const loaded = await loadTarget(ctx, userId, status === "banned" ? "ban" : "suspend");
  if ("error" in loaded) return fail(loaded.error!);
  await db.update(users).set({ status, statusReason: reason, updatedAt: new Date() }).where(eq(users.id, userId));
  await recordAudit({
    actor: auditActor(ctx),
    action: status === "banned" ? "user.banned" : "user.suspended",
    targetType: "user",
    targetId: userId,
    diff: { status: { from: loaded.target.status, to: status }, reason },
    ...(await getRequestMeta()),
  });
  return ok(undefined);
}

export async function reactivateUserAction(userId: string): Promise<ActionResult> {
  const ctx = await requireAdmin({ next: PATH });
  const loaded = await loadTarget(ctx, userId, "reactivate");
  if ("error" in loaded) return fail(loaded.error!);
  await db.update(users).set({ status: "active", statusReason: null, updatedAt: new Date() }).where(eq(users.id, userId));
  await recordAudit({
    actor: auditActor(ctx),
    action: "user.reactivated",
    targetType: "user",
    targetId: userId,
    diff: { status: { from: loaded.target.status, to: "active" } },
    ...(await getRequestMeta()),
  });
  return ok(undefined);
}

export async function revokeUserSessionsAction(userId: string): Promise<ActionResult> {
  const ctx = await requireAdmin({ next: PATH });
  const loaded = await loadTarget(ctx, userId, "revoke_sessions");
  if ("error" in loaded) return fail(loaded.error!);
  const count = await invalidateUserSessions(userId);
  await recordAudit({ actor: auditActor(ctx), action: "user.sessions_revoked", targetType: "user", targetId: userId, diff: { count }, ...(await getRequestMeta()) });
  return ok(undefined);
}

/** Owner only, with a fresh second factor (BP §8.4: role change is sensitive). */
export async function setAdminRoleAction(userId: string, makeAdmin: boolean): Promise<ActionResult> {
  const ctx = await requireAdmin({ next: PATH });
  const loaded = await loadTarget(ctx, userId, makeAdmin ? "make_admin" : "remove_admin");
  if ("error" in loaded) return fail(loaded.error!);
  if (!hasRecentMfa(ctx)) return needsFreshMfa();
  if (makeAdmin) {
    await db.insert(userRoles).values({ userId, role: "admin", grantedBy: ctx.user.id }).onConflictDoNothing();
  } else {
    await db.delete(userRoles).where(eq(userRoles.userId, userId));
  }
  await recordAudit({
    actor: auditActor(ctx),
    action: makeAdmin ? "user.role_granted" : "user.role_revoked",
    targetType: "user",
    targetId: userId,
    diff: { role: { from: loaded.target.role ?? "user", to: makeAdmin ? "admin" : "user" } },
    ...(await getRequestMeta()),
  });
  return ok(undefined);
}
