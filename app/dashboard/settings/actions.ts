"use server";

import { requestExport } from "@/lib/account/export-zip";
import { enqueueDataExport } from "@/lib/jobs/dispatch";

import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { AccountActionError, createEmailChangeToken, deleteUserAccount } from "@/lib/account";
import { recordAudit } from "@/lib/audit";
import { clearSessionCookie } from "@/lib/auth/cookies";
import { auditActor, requireUser } from "@/lib/auth/guards";
import { burnPasswordCheck, verifyPassword } from "@/lib/auth/password";
import { findUserByEmail, isTotpEnabled, verifySecondFactor } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { getEmailSender } from "@/lib/email";
import { fail, ok, zodFieldErrors, type ActionResult } from "@/lib/forms/result";
import { logger } from "@/lib/logger";
import { savePreferences } from "@/lib/profile";
import { appearanceSchema, deleteAccountSchema, emailChangeSchema, nameSchema, notificationPrefsSchema } from "@/lib/profile/schemas";
import { LIMITS, rateLimit, retryMessage } from "@/lib/rate-limit";
import { getPublicOrigin, getRequestMeta } from "@/lib/request";

const CHECK = "Check the highlighted fields.";

export async function updateNameAction(input: unknown): Promise<ActionResult> {
  const ctx = await requireUser({ next: "/dashboard/settings" });
  const parsed = nameSchema.safeParse(input);
  if (!parsed.success) return fail(CHECK, zodFieldErrors(parsed.error.issues));
  await db.update(users).set({ name: parsed.data.name, updatedAt: new Date() }).where(eq(users.id, ctx.user.id));
  await recordAudit({ actor: auditActor(ctx), action: "account.name_changed", targetType: "user", targetId: ctx.user.id, ...(await getRequestMeta()) });
  return ok(undefined, "Name saved.");
}

async function passwordMatches(userId: string, password: string): Promise<boolean> {
  const [row] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, userId));
  if (!row?.hash) {
    await burnPasswordCheck(password);
    return false;
  }
  return verifyPassword(row.hash, password);
}

/** Send a confirmation link to the new address; the change applies when it is opened. */
export async function requestEmailChangeAction(input: unknown): Promise<ActionResult> {
  const ctx = await requireUser({ next: "/dashboard/settings" });
  const parsed = emailChangeSchema.safeParse(input);
  if (!parsed.success) return fail(CHECK, zodFieldErrors(parsed.error.issues));
  const sender = getEmailSender(ctx.settings.email);
  if (!sender) return fail("Email delivery isn't configured on this site, so a new address can't be confirmed. Ask the administrator.");
  const limit = await rateLimit("email-change", ctx.user.id, LIMITS.passwordReset);
  if (!limit.ok) return fail(retryMessage(limit));
  if (parsed.data.newEmail === ctx.user.email.toLowerCase()) return fail("That is already your email.", { newEmail: "Enter a different email" });
  if (!(await passwordMatches(ctx.user.id, parsed.data.password))) return fail("That password is not correct.", { password: "Incorrect password" });
  if (await findUserByEmail(parsed.data.newEmail)) return fail("Another account already uses this email.", { newEmail: "Already in use" });

  const token = await createEmailChangeToken(ctx.user.id, parsed.data.newEmail);
  const link = `${await getPublicOrigin()}/verify-email?token=${encodeURIComponent(token)}`;
  try {
    await sender.send({
      to: parsed.data.newEmail,
      subject: `Confirm your new email for ${ctx.settings.siteName}`,
      text: `Hello ${ctx.user.name},\n\nOpen this link to use this address for your account. It expires in one hour:\n${link}\n\nIf you did not ask for this, ignore this email.`,
    });
  } catch (error) {
    logger.error({ err: error }, "email change: send failed");
    return fail("The confirmation email could not be sent. Try again later.");
  }
  // Tell the current address too, so a hijacked session can't quietly move the account.
  sender
    .send({
      to: ctx.user.email,
      subject: `Email change requested on ${ctx.settings.siteName}`,
      text: `Someone signed in to your account asked to change its email to ${parsed.data.newEmail}. If this wasn't you, change your password now and sign out of other sessions.`,
    })
    .catch((error) => logger.warn({ err: error }, "email change: notice to old address failed"));
  await recordAudit({ actor: auditActor(ctx), action: "account.email_change_requested", targetType: "user", targetId: ctx.user.id, diff: { to: parsed.data.newEmail }, ...(await getRequestMeta()) });
  return ok(undefined, `We sent a confirmation link to ${parsed.data.newEmail}. Your email changes when you open it.`);
}

export async function saveNotificationPrefsAction(input: unknown): Promise<ActionResult> {
  const ctx = await requireUser({ next: "/dashboard/settings/notifications" });
  const parsed = notificationPrefsSchema.safeParse(input);
  if (!parsed.success) return fail(CHECK, zodFieldErrors(parsed.error.issues));
  // Saving with recommendations on also resumes them after an automatic pause.
  await savePreferences(ctx.user.id, { ...parsed.data, ...(parsed.data.autoRecommendations ? { autoRecommendationsPaused: null } : {}) });
  return ok(undefined, "Notification settings saved.");
}

/** Build a ZIP of everything (SPEC §O.3); the user is notified when it's ready. */
export async function requestDataExportAction(): Promise<ActionResult> {
  const ctx = await requireUser({ next: "/dashboard/settings/data" });
  const limit = await rateLimit("export-zip", ctx.user.id, { limit: 3, windowSeconds: 86_400 });
  if (!limit.ok) return fail(retryMessage(limit));
  const r = await requestExport(ctx.user.id);
  if ("error" in r) return fail(r.error);
  await enqueueDataExport(r.id);
  return ok(undefined, "Building your export. You'll get a notification when it's ready.");
}

export async function saveAppearanceAction(input: unknown): Promise<ActionResult> {
  const ctx = await requireUser({ next: "/dashboard/settings/appearance" });
  const parsed = appearanceSchema.safeParse(input);
  if (!parsed.success) return fail("Check the form.");
  await savePreferences(ctx.user.id, parsed.data);
  return ok(undefined, "Appearance saved.");
}

/**
 * Delete my account (BP §9). Needs the password (or, for Google-only accounts, the
 * typed confirmation alone) and a 2FA code when 2FA is on. The owner must hand over first.
 */
export async function deleteAccountAction(input: unknown): Promise<ActionResult | void> {
  const ctx = await requireUser({ next: "/dashboard/settings/data" });
  const parsed = deleteAccountSchema.safeParse(input);
  if (!parsed.success) return fail(CHECK, zodFieldErrors(parsed.error.issues));
  if (ctx.isOwner) return fail("The owner account can't be deleted while it owns this site.");
  const limit = await rateLimit("account-delete", ctx.user.id, LIMITS.mfa);
  if (!limit.ok) return fail(retryMessage(limit));

  const [row] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, ctx.user.id));
  if (row?.hash && !(await verifyPassword(row.hash, parsed.data.password))) {
    return fail("That password is not correct.", { password: "Incorrect password" });
  }
  if (await isTotpEnabled(ctx.user.id)) {
    const second = await verifySecondFactor(ctx.user.id, parsed.data.code);
    if (!second.ok) return fail("That code is not correct.", { code: "Enter a current code or a recovery code" });
  }

  const meta = await getRequestMeta();
  try {
    const { files } = await deleteUserAccount(ctx.user.id);
    await recordAudit({ actor: auditActor(ctx), action: "account.deleted", targetType: "user", targetId: ctx.user.id, diff: { files }, ...meta });
  } catch (error) {
    if (error instanceof AccountActionError) return fail(error.message);
    throw error;
  }
  await clearSessionCookie();
  redirect("/login?deleted=1");
}
