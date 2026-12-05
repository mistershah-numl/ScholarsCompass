"use server";

import { and, eq } from "drizzle-orm";
import { recordAudit } from "@/lib/audit";
import { auditActor, hasRecentMfa, requireUser } from "@/lib/auth/guards";
import { passwordProblems, verifyPassword } from "@/lib/auth/password";
import { changePasswordSchema } from "@/lib/auth/schemas";
import { regenerateRecoveryCodes, removeTotp, setPassword } from "@/lib/auth/service";
import { invalidateUserSessions } from "@/lib/auth/sessions";
import { db } from "@/lib/db";
import { sessions, users } from "@/lib/db/schema";
import { fail, needsFreshMfa, ok, zodFieldErrors, type ActionResult } from "@/lib/forms/result";
import { LIMITS, rateLimit, retryMessage } from "@/lib/rate-limit";
import { getRequestMeta } from "@/lib/request";

const PATH = "/dashboard/settings/security";

export async function changePasswordAction(input: unknown): Promise<ActionResult> {
  const ctx = await requireUser({ next: PATH });
  const parsed = changePasswordSchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  const limit = await rateLimit("login", ctx.user.email, LIMITS.login);
  if (!limit.ok) return fail(retryMessage(limit));
  const [row] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, ctx.user.id));
  if (row?.hash && !(await verifyPassword(row.hash, parsed.data.current))) {
    return fail("Your current password is incorrect.", { current: "Incorrect password" });
  }
  const problem = passwordProblems(parsed.data.password, ctx.user.email);
  if (problem) return fail(problem, { password: problem });
  await setPassword(ctx.user.id, parsed.data.password);
  const signedOut = await invalidateUserSessions(ctx.user.id, ctx.session.id);
  await recordAudit({ actor: auditActor(ctx), action: "auth.password_changed", diff: { otherSessionsSignedOut: signedOut }, ...(await getRequestMeta()) });
  return ok(undefined, row?.hash ? "Password changed. Your other sessions were signed out." : "Password set.");
}

export async function regenerateRecoveryCodesAction(): Promise<ActionResult<{ codes: string[] }>> {
  const ctx = await requireUser({ next: PATH });
  if (!ctx.user.totpEnabled) return fail("Two-factor authentication is not on.");
  if (!hasRecentMfa(ctx)) return needsFreshMfa();
  const codes = await regenerateRecoveryCodes(ctx.user.id);
  await recordAudit({ actor: auditActor(ctx), action: "auth.recovery_codes_regenerated", ...(await getRequestMeta()) });
  return ok({ codes });
}

export async function disableTwoFactorAction(): Promise<ActionResult> {
  const ctx = await requireUser({ next: PATH });
  if (ctx.isAdmin) return fail("Two-factor authentication is required for administrators and cannot be turned off.");
  if (!ctx.user.totpEnabled) return fail("Two-factor authentication is already off.");
  if (!hasRecentMfa(ctx)) return needsFreshMfa();
  await removeTotp(ctx.user.id);
  await recordAudit({ actor: auditActor(ctx), action: "auth.mfa_disabled", ...(await getRequestMeta()) });
  // removeTotp signs out every session, including this one.
  return ok(undefined);
}

export async function revokeSessionAction(sessionId: string): Promise<ActionResult> {
  const ctx = await requireUser({ next: PATH });
  if (typeof sessionId !== "string" || sessionId.length > 100) return fail("Unknown session.");
  if (sessionId === ctx.session.id) return fail("Use Sign out to end the session you are using.");
  // Ownership is enforced in the query: a user can only revoke their own sessions.
  const deleted = await db
    .delete(sessions)
    .where(and(eq(sessions.id, sessionId), eq(sessions.userId, ctx.user.id)))
    .returning({ id: sessions.id });
  if (!deleted.length) return fail("That session no longer exists.");
  await recordAudit({ actor: auditActor(ctx), action: "auth.session_revoked", targetType: "session", targetId: sessionId.slice(0, 12), ...(await getRequestMeta()) });
  return ok(undefined);
}

export async function revokeOtherSessionsAction(): Promise<ActionResult> {
  const ctx = await requireUser({ next: PATH });
  const count = await invalidateUserSessions(ctx.user.id, ctx.session.id);
  await recordAudit({ actor: auditActor(ctx), action: "auth.sessions_revoked_all_others", diff: { count }, ...(await getRequestMeta()) });
  return ok(undefined, count ? `Signed out ${count} other session${count === 1 ? "" : "s"}.` : "No other sessions were active.");
}
