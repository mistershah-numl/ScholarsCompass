"use server";

import { eq } from "drizzle-orm";
import { z } from "zod";
import { loadTarget } from "@/lib/admin/load-target";
import { recordAudit } from "@/lib/audit";
import { auditActor, requireAdmin, type AuthContext } from "@/lib/auth/guards";
import { verifyPassword } from "@/lib/auth/password";
import { verifySecondFactor } from "@/lib/auth/service";
import { PROVIDER_INFO } from "@/lib/ai/constants";
import { deleteKey, getKeyById, KeyError, revealUserKey, setKeyStatus, testStoredKey, type KeyView } from "@/lib/ai/keys";
import { revealSchema, userOverrideSchema } from "@/lib/ai/schemas";
import { parseAiSettings } from "@/lib/ai/settings";
import { adjustCredits } from "@/lib/credits";
import { PlanError, assignPlan, endPlan } from "@/lib/plans";
import { approveWriteMode, startImpersonation } from "@/lib/admin/impersonation";
import { redirect } from "next/navigation";
import { adjustCreditsSchema } from "@/lib/credits/schemas";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { fail, ok, zodFieldErrors, type ActionResult } from "@/lib/forms/result";
import { notify } from "@/lib/notifications";
import { LIMITS, rateLimit, retryMessage } from "@/lib/rate-limit";
import { getRequestMeta } from "@/lib/request";
import { readSettingsFresh } from "@/lib/settings";

const PATH = "/dashboard/admin/users";
const uuid = z.string().uuid();

/** Load a user's key and check the admin may act on its owner. */
async function loadUserKey(
  keyId: unknown,
  action: "manage_keys" | "view_key",
): Promise<{ error: string } | { ctx: AuthContext; key: KeyView }> {
  const ctx = await requireAdmin({ next: PATH });
  if (!uuid.safeParse(keyId).success) return { error: "Key not found." };
  const key = await getKeyById(keyId as string);
  if (!key || key.ownerType !== "user" || !key.userId) return { error: "Key not found." };
  const loaded = await loadTarget(ctx, key.userId, action);
  if ("error" in loaded) return { error: loaded.error ?? "Not allowed." };
  return { ctx, key };
}

export async function adminTestUserKeyAction(keyId: string): Promise<ActionResult<{ message: string }>> {
  const loaded = await loadUserKey(keyId, "manage_keys");
  if ("error" in loaded) return fail(loaded.error);
  const limit = await rateLimit("keyTest", loaded.ctx.user.id, LIMITS.keyTest);
  if (!limit.ok) return fail(retryMessage(limit));
  const result = await testStoredKey(keyId);
  return ok({ message: result.ok ? result.detail : result.message });
}

/** Disable (revoke) or re-enable a user's key. The user is told either way. */
export async function adminSetUserKeyEnabledAction(keyId: string, enabled: boolean): Promise<ActionResult> {
  const loaded = await loadUserKey(keyId, "manage_keys");
  if ("error" in loaded) return fail(loaded.error);
  const { ctx, key } = loaded;
  await setKeyStatus(keyId, enabled ? "active" : "revoked", enabled ? null : "Disabled by an administrator.");
  await recordAudit({
    actor: auditActor(ctx),
    action: enabled ? "key.enabled" : "key.disabled",
    targetType: "user",
    targetId: key.userId!,
    diff: { keyId, provider: key.provider, last4: key.last4 },
    ...(await getRequestMeta()),
  });
  await notify(key.userId!, {
    kind: "key_admin",
    title: `An administrator ${enabled ? "re-enabled" : "disabled"} your ${PROVIDER_INFO[key.provider].label} key (••••${key.last4})`,
    body: enabled ? "It will be used again for your requests." : "It will not be used until it is re-enabled. Contact the administrator if you have questions.",
    link: "/dashboard/settings/api-keys",
  });
  return ok(undefined);
}

export async function adminDeleteUserKeyAction(keyId: string): Promise<ActionResult> {
  const loaded = await loadUserKey(keyId, "manage_keys");
  if ("error" in loaded) return fail(loaded.error);
  const { ctx, key } = loaded;
  try {
    await deleteKey({ type: "user", userId: key.userId! }, keyId);
  } catch (error) {
    if (error instanceof KeyError) return fail(error.message);
    throw error;
  }
  await recordAudit({
    actor: auditActor(ctx),
    action: "key.deleted",
    targetType: "user",
    targetId: key.userId!,
    diff: { keyId, provider: key.provider, last4: key.last4, by: "admin" },
    ...(await getRequestMeta()),
  });
  await notify(key.userId!, {
    kind: "key_admin",
    title: `An administrator deleted your ${PROVIDER_INFO[key.provider].label} key (••••${key.last4})`,
    body: "The key was erased from this platform. You can add a key again in Settings.",
    link: "/dashboard/settings/api-keys",
  });
  return ok(undefined);
}

/**
 * Reveal a user's key (BP §5.3): only while the owner allows it, with the
 * admin's password, a fresh TOTP code and a written reason. Every reveal is
 * audited and listed in the user's key access history.
 */
export async function revealUserKeyAction(input: unknown): Promise<ActionResult<{ secret: string }>> {
  const parsed = revealSchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  const loaded = await loadUserKey(parsed.data.keyId, "view_key");
  if ("error" in loaded) return fail(loaded.error);
  const { ctx, key } = loaded;
  const settings = parseAiSettings((await readSettingsFresh()).ai);
  if (!settings.allowAdminKeyReveal) return fail("Viewing user keys is turned off. Only the owner can turn it on.");
  const limit = await rateLimit("keyReveal", ctx.user.id, LIMITS.keyReveal);
  if (!limit.ok) return fail(retryMessage(limit));

  const [me] = await db.select({ passwordHash: users.passwordHash }).from(users).where(eq(users.id, ctx.user.id));
  if (!me?.passwordHash || !(await verifyPassword(me.passwordHash, parsed.data.password))) {
    await recordAudit({ actor: auditActor(ctx), action: "key.reveal_denied", targetType: "user", targetId: key.userId!, diff: { keyId: key.id, cause: "password" }, ...(await getRequestMeta()) });
    return fail("That password is not correct.", { password: "Incorrect password" });
  }
  const second = await verifySecondFactor(ctx.user.id, parsed.data.code);
  if (!second.ok) {
    await recordAudit({ actor: auditActor(ctx), action: "key.reveal_denied", targetType: "user", targetId: key.userId!, diff: { keyId: key.id, cause: "code" }, ...(await getRequestMeta()) });
    return fail("That code is not correct or was already used.", { code: "Enter a new code from your authenticator app" });
  }

  const { secret } = await revealUserKey(key.id);
  // Audit first: if this fails, the secret is not returned.
  await recordAudit({
    actor: auditActor(ctx),
    action: "key.reveal",
    targetType: "user",
    targetId: key.userId!,
    diff: { keyId: key.id, provider: key.provider, last4: key.last4, reason: parsed.data.reason },
    ...(await getRequestMeta()),
  });
  await notify(key.userId!, {
    kind: "key_reveal",
    title: `An administrator viewed your ${PROVIDER_INFO[key.provider].label} key (••••${key.last4})`,
    body: "This is recorded in your key access history.",
    link: "/dashboard/settings/api-keys",
  });
  return ok({ secret });
}

export async function setUserAiOverrideAction(input: unknown): Promise<ActionResult> {
  const ctx = await requireAdmin({ next: PATH });
  const parsed = userOverrideSchema.safeParse(input);
  if (!parsed.success) return fail("Check the form.");
  const loaded = await loadTarget(ctx, parsed.data.userId, "set_ai_override");
  if ("error" in loaded) return fail(loaded.error!);
  const [before] = await db.select({ aiOverride: users.aiOverride }).from(users).where(eq(users.id, parsed.data.userId));
  await db.update(users).set({ aiOverride: parsed.data.override, updatedAt: new Date() }).where(eq(users.id, parsed.data.userId));
  await recordAudit({
    actor: auditActor(ctx),
    action: "user.ai_override",
    targetType: "user",
    targetId: parsed.data.userId,
    diff: { aiOverride: { from: before?.aiOverride, to: parsed.data.override } },
    ...(await getRequestMeta()),
  });
  return ok(undefined, "Saved.");
}

/** Manual credit adjustment (SPEC §M.4): a pool, an amount and a reason. Audited; the user is told. */
export async function adjustCreditsAction(userId: string, input: unknown): Promise<ActionResult> {
  const ctx = await requireAdmin({ next: PATH });
  const loaded = await loadTarget(ctx, userId, "adjust_credits");
  if ("error" in loaded) return fail(loaded.error ?? "Not allowed.");
  const parsed = adjustCreditsSchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  const delta = Number(parsed.data.amount);
  const balance = await adjustCredits({ userId, pool: parsed.data.pool, delta, reason: "admin_adjustment", note: parsed.data.note, createdBy: ctx.user.id });
  await recordAudit({ actor: auditActor(ctx), action: "credits.adjusted", targetType: "user", targetId: userId, diff: { pool: parsed.data.pool, delta, note: parsed.data.note, balance }, ...(await getRequestMeta()) });
  await notify(userId, {
    kind: "credits.adjusted",
    title: `${delta > 0 ? "Added" : "Removed"} ${Math.abs(delta)} ${parsed.data.pool} credit${Math.abs(delta) === 1 ? "" : "s"}`,
    body: parsed.data.note,
    link: "/dashboard/plans",
  });
  return ok(undefined, `Done. New balance: ${balance ?? "unchanged"}.`);
}

/** Change a user's plan (BP §5.2 user detail). */
export async function assignPlanAction(userId: string, planId: string, grantCredits: boolean): Promise<ActionResult> {
  const ctx = await requireAdmin({ next: PATH });
  const loaded = await loadTarget(ctx, userId, "adjust_credits");
  if ("error" in loaded) return fail(loaded.error ?? "Not allowed.");
  if (planId === "") {
    await endPlan(userId);
    await recordAudit({ actor: auditActor(ctx), action: "plan.ended_by_admin", targetType: "user", targetId: userId, ...(await getRequestMeta()) });
    return ok(undefined, "Plan ended.");
  }
  if (!uuid.safeParse(planId).success) return fail("Unknown plan.");
  try {
    await assignPlan(userId, planId, ctx.user.id, Boolean(grantCredits));
  } catch (error) {
    if (error instanceof PlanError) return fail(error.message);
    throw error;
  }
  await recordAudit({ actor: auditActor(ctx), action: "plan.assigned_by_admin", targetType: "user", targetId: userId, diff: { planId, grantCredits }, ...(await getRequestMeta()) });
  return ok(undefined, "Plan changed.");
}

/** Start viewing as a user (BP §5.2): read-only, reason required, audited. */
export async function startImpersonationAction(userId: string, reason: string): Promise<ActionResult> {
  const ctx = await requireAdmin({ next: PATH });
  const loaded = await loadTarget(ctx, userId, "impersonate");
  if ("error" in loaded) return fail(loaded.error ?? "Not allowed.");
  const why = String(reason ?? "").trim();
  if (why.length < 10) return fail("Write a reason (at least 10 characters).", { reason: "Required" });
  const row = await startImpersonation(ctx.user.id, userId, why.slice(0, 500));
  await recordAudit({ actor: auditActor(ctx), action: "admin.impersonate_start", targetType: "user", targetId: userId, diff: { reason: why, impersonationId: row.id }, ...(await getRequestMeta()) });
  redirect("/dashboard");
}

/** The owner approves an admin's request for write mode. */
export async function approveWriteModeAction(impersonationId: string): Promise<ActionResult> {
  const ctx = await requireAdmin({ next: PATH });
  if (!ctx.isOwner) return fail("Only the owner can approve write mode.");
  if (!uuid.safeParse(impersonationId).success) return fail("Not found.");
  const row = await approveWriteMode(ctx.user.id, impersonationId);
  if (!row) return fail("This request is no longer open.");
  await recordAudit({ actor: auditActor(ctx), action: "admin.impersonate_write_approved", targetType: "user", targetId: row.targetId, diff: { adminId: row.adminId }, ...(await getRequestMeta()) });
  return ok(undefined, "Approved.");
}
