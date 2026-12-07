"use server";

import { ensureDefaultPlan } from "@/lib/plans";

import { redirect } from "next/navigation";
import { accessDecision, registrationDecision } from "@/lib/access/policy";
import { recordAudit } from "@/lib/audit";
import { clearSessionCookie, getSessionCookie, setSessionCookie } from "@/lib/auth/cookies";
import { getCurrentSession } from "@/lib/auth/current";
import { getAllowlist } from "@/lib/auth/guards";
import { passwordProblems } from "@/lib/auth/password";
import {
  forgotPasswordSchema,
  loginSchema,
  resetPasswordSchema,
  safeNext,
  secondFactorSchema,
  signupSchema,
  totpConfirmSchema,
} from "@/lib/auth/schemas";
import {
  AccountError,
  authenticatePassword,
  confirmTotpEnrollment,
  createPasswordResetToken,
  findUserByEmail,
  lookupInvite,
  peekPasswordResetToken,
  registerUser,
  resetPasswordWithToken,
  verifySecondFactor,
} from "@/lib/auth/service";
import { createSession, invalidateSessionToken, isMfaPending, markSessionMfaVerified } from "@/lib/auth/sessions";
import { getEmailSender } from "@/lib/email";
import { fail, ok, zodFieldErrors, type ActionResult } from "@/lib/forms/result";
import { logger } from "@/lib/logger";
import { LIMITS, rateLimit, retryMessage } from "@/lib/rate-limit";
import { getPublicOrigin, getRequestMeta } from "@/lib/request";
import { getSettings, isSetupComplete } from "@/lib/settings";
import { verifyTurnstile } from "@/lib/turnstile";

const ACCESS_MESSAGES = {
  private: "This instance is private. Only its owner and administrators can sign in.",
  maintenance: "The site is under maintenance. Please try again later.",
  not_allowlisted: "Your email is not on this instance's allowlist.",
} as const;

export async function loginAction(input: unknown): Promise<ActionResult | void> {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  const { email, password, next } = parsed.data;
  const meta = await getRequestMeta();

  const byEmail = await rateLimit("login", email, LIMITS.login);
  const byIp = await rateLimit("login-ip", meta.ip ?? "unknown", LIMITS.loginIp);
  if (!byEmail.ok || !byIp.ok) return fail(retryMessage(byEmail.ok ? byIp : byEmail));

  const userId = await authenticatePassword(email, password);
  if (!userId) {
    await recordAudit({ actor: null, action: "auth.login_failed", targetType: "email", targetId: email.toLowerCase(), ...meta });
    return fail("The email or password is incorrect.");
  }

  const settings = await getSettings();
  const user = (await findUserByEmail(email))!;
  if (isSetupComplete(settings)) {
    const decision = accessDecision({
      mode: settings.accessMode,
      maintenance: settings.maintenanceMode,
      role: user.role,
      status: user.status,
      email: user.email,
      allowlist: settings.accessMode === "allowlist" ? await getAllowlist() : [],
    });
    if (decision === "private" || decision === "maintenance" || decision === "not_allowlisted") {
      return fail(ACCESS_MESSAGES[decision]);
    }
    // Suspended/banned users get a session so they can read the reason on /suspended.
  }

  const { token, expiresAt } = await createSession(userId, { ...meta, mfaVerified: false });
  await setSessionCookie(token, expiresAt);
  await recordAudit({ actor: { id: userId, email: user.email, role: user.role ?? "user" }, action: "auth.login", ...meta });

  const current = await getCurrentSession();
  if (current && isMfaPending(current)) {
    redirect(next ? `/login/two-factor?next=${encodeURIComponent(safeNext(next))}` : "/login/two-factor");
  }
  redirect(isSetupComplete(settings) ? safeNext(next) : "/setup");
}

export async function verifyLoginMfaAction(input: unknown): Promise<ActionResult | void> {
  const parsed = secondFactorSchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  const current = await getCurrentSession();
  if (!current) redirect("/login");
  const limit = await rateLimit("mfa", current.user.id, LIMITS.mfa);
  if (!limit.ok) return fail(retryMessage(limit));

  const meta = await getRequestMeta();
  const result = await verifySecondFactor(current.user.id, parsed.data.code);
  const actor = { id: current.user.id, email: current.user.email, role: current.user.role ?? "user" };
  if (!result.ok) {
    await recordAudit({ actor, action: "auth.mfa_failed", ...meta });
    return fail("That code is not valid. Codes change every 30 seconds; recovery codes work once.");
  }
  await markSessionMfaVerified(current.session.id);
  await recordAudit({ actor, action: result.method === "recovery" ? "auth.mfa_recovery_code_used" : "auth.mfa_verified", ...meta });
  const settings = await getSettings();
  redirect(isSetupComplete(settings) ? safeNext(parsed.data.next) : "/setup");
}

/** Re-confirm the second factor before a sensitive action (BP §8.4). */
export async function freshMfaAction(input: unknown): Promise<ActionResult | void> {
  const parsed = secondFactorSchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  const current = await getCurrentSession();
  if (!current) redirect("/login");
  const limit = await rateLimit("mfa", current.user.id, LIMITS.mfa);
  if (!limit.ok) return fail(retryMessage(limit));
  const result = await verifySecondFactor(current.user.id, parsed.data.code);
  if (!result.ok) return fail("That code is not valid.");
  await markSessionMfaVerified(current.session.id);
  await recordAudit({
    actor: { id: current.user.id, email: current.user.email, role: current.user.role ?? "user" },
    action: "auth.mfa_reconfirmed",
    ...(await getRequestMeta()),
  });
  redirect(safeNext(parsed.data.next));
}

export async function confirmTotpEnrollmentAction(input: unknown): Promise<ActionResult<{ recoveryCodes: string[] }>> {
  const parsed = totpConfirmSchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  const current = await getCurrentSession();
  if (!current || isMfaPending(current)) return fail("Sign in again to set up two-factor authentication.");
  const limit = await rateLimit("mfa", current.user.id, LIMITS.mfa);
  if (!limit.ok) return fail(retryMessage(limit));
  try {
    const recoveryCodes = await confirmTotpEnrollment(current.user.id, parsed.data.code);
    await markSessionMfaVerified(current.session.id);
    await recordAudit({
      actor: { id: current.user.id, email: current.user.email, role: current.user.role ?? "user" },
      action: "auth.mfa_enabled",
      targetType: "user",
      targetId: current.user.id,
      ...(await getRequestMeta()),
    });
    return ok({ recoveryCodes });
  } catch (error) {
    if (error instanceof AccountError) return fail(error.message, { code: error.message });
    throw error;
  }
}

export async function signupAction(input: unknown): Promise<ActionResult | void> {
  const parsed = signupSchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  const { name, email, password, invite, turnstileToken } = parsed.data;
  const problem = passwordProblems(password, email);
  if (problem) return fail(problem, { password: problem });

  const meta = await getRequestMeta();
  const limit = await rateLimit("signup", meta.ip ?? "unknown", LIMITS.signup);
  if (!limit.ok) return fail(retryMessage(limit));

  const settings = await getSettings();
  if (!(await verifyTurnstile(settings, turnstileToken, meta.ip))) {
    return fail("We could not verify that you are human. Please complete the check and try again.");
  }
  const inviteLookup = await lookupInvite(invite);
  const decision = registrationDecision({
    mode: settings.accessMode,
    setupComplete: isSetupComplete(settings),
    email,
    allowlist: settings.accessMode === "allowlist" ? await getAllowlist() : [],
    invite: inviteLookup.valid ? { valid: true } : inviteLookup,
  });
  if (!decision.ok) {
    const messages: Record<typeof decision.reason, string> = {
      setup_incomplete: "This instance is not set up yet.",
      private: "Registration is closed on this instance.",
      invite_required: "Registration is by invitation only. Use the invite link you received.",
      invite_invalid: "This invite link is invalid, expired, or already used.",
      not_allowlisted: "Registration is limited to approved email addresses or domains, and yours is not on the list.",
    };
    return fail(messages[decision.reason]);
  }

  try {
    const user = await registerUser({ email, name, password, inviteCode: invite, consumeInvite: decision.consumesInvite });
    await ensureDefaultPlan(user.id).catch(() => undefined);
    await recordAudit({
      actor: { id: user.id, email: user.email, role: "user" },
      action: "auth.signup",
      targetType: "user",
      targetId: user.id,
      diff: { viaInvite: decision.consumesInvite, accessMode: settings.accessMode },
      ...meta,
    });
    const { token, expiresAt } = await createSession(user.id, meta);
    await setSessionCookie(token, expiresAt);
  } catch (error) {
    if (error instanceof AccountError) {
      // Same wording for "taken" as for other failures would hide nothing here: the
      // login form already tells people to sign in; be helpful instead.
      return fail(error.code === "email_taken" ? "An account with this email already exists. Sign in instead." : error.message);
    }
    throw error;
  }
  redirect("/onboarding");
}

export async function logoutAction(): Promise<void> {
  const token = await getSessionCookie();
  const current = await getCurrentSession();
  if (token) await invalidateSessionToken(token);
  await clearSessionCookie();
  if (current) {
    await recordAudit({
      actor: { id: current.user.id, email: current.user.email, role: current.user.role ?? "user" },
      action: "auth.logout",
      ...(await getRequestMeta()),
    });
  }
  redirect("/login");
}

const RESET_SENT = "If an account exists for that email, a reset link is on its way. It expires in one hour.";

export async function forgotPasswordAction(input: unknown): Promise<ActionResult> {
  const parsed = forgotPasswordSchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  const settings = await getSettings();
  const sender = getEmailSender(settings.email);
  if (!sender) return fail("Email delivery is not configured on this instance, so reset links cannot be sent.");
  const meta = await getRequestMeta();
  const byIp = await rateLimit("reset-ip", meta.ip ?? "unknown", LIMITS.passwordReset);
  const byEmail = await rateLimit("reset", parsed.data.email, LIMITS.passwordReset);
  if (!byIp.ok || !byEmail.ok) return fail(retryMessage(byIp.ok ? byEmail : byIp));

  const user = await findUserByEmail(parsed.data.email);
  if (user && user.status !== "banned") {
    const token = await createPasswordResetToken(user.id);
    const link = `${await getPublicOrigin()}/reset-password?token=${encodeURIComponent(token)}`;
    try {
      await sender.send({
        to: user.email,
        subject: `Reset your ${settings.siteName} password`,
        text: `Hello ${user.name},\n\nUse this link to choose a new password. It expires in one hour:\n${link}\n\nIf you did not ask for this, you can ignore this email.`,
      });
      await recordAudit({ actor: { id: user.id, email: user.email }, action: "auth.password_reset_requested", ...meta });
    } catch (error) {
      logger.error({ err: error }, "password reset email failed");
      return fail("The reset email could not be sent. Please try again later or contact the administrator.");
    }
  }
  return ok(undefined, RESET_SENT);
}

export async function resetPasswordAction(input: unknown): Promise<ActionResult | void> {
  const parsed = resetPasswordSchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  const meta = await getRequestMeta();
  const limit = await rateLimit("reset-ip", meta.ip ?? "unknown", LIMITS.passwordReset);
  if (!limit.ok) return fail(retryMessage(limit));
  const target = await peekPasswordResetToken(parsed.data.token);
  if (!target) return fail("This reset link is invalid or has expired. Request a new one.");
  const problem = passwordProblems(parsed.data.password, target.email);
  if (problem) return fail(problem, { password: problem });
  try {
    const userId = await resetPasswordWithToken(parsed.data.token, parsed.data.password);
    await recordAudit({ actor: { id: userId, email: target.email }, action: "auth.password_reset", targetType: "user", targetId: userId, ...meta });
  } catch (error) {
    if (error instanceof AccountError) return fail(error.message);
    throw error;
  }
  redirect("/login?reset=1");
}
