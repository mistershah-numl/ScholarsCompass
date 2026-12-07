"use server";

import { recordAudit } from "@/lib/audit";
import { GOOGLE_SECRET_CONTEXT } from "@/lib/auth/google";
import { auditActor, requireAdmin } from "@/lib/auth/guards";
import { seal } from "@/lib/crypto/secretbox";
import type { EmailSettings } from "@/lib/db/schema";
import { getEmailSender, RESEND_CONTEXT, SMTP_CONTEXT } from "@/lib/email";
import { fail, ok, zodFieldErrors, type ActionResult } from "@/lib/forms/result";
import { logger } from "@/lib/logger";
import { LIMITS, rateLimit, retryMessage } from "@/lib/rate-limit";
import { getRequestMeta } from "@/lib/request";
import { scrubString } from "@/lib/security/redact";
import { getSettings, readSettingsFresh, updateSettings } from "@/lib/settings";
import { IdentityError, identitySchema, saveIdentity } from "@/lib/site/identity";
import { TURNSTILE_CONTEXT } from "@/lib/turnstile";
import { legalSchema } from "@/lib/legal";
import { documentSettingsFormSchema } from "@/lib/documents/schemas";
import { MICROSOFT_SECRET_CONTEXT } from "@/lib/mailbox/oauth";
import { emailFormSchema, mailboxImportFormSchema, signInFormSchema } from "./schemas";

const PATH = "/dashboard/admin/site";

export async function saveSiteIdentityAction(formData: FormData): Promise<ActionResult> {
  const ctx = await requireAdmin({ next: PATH });
  const parsed = identitySchema.safeParse({
    siteName: formData.get("siteName"),
    supportEmail: formData.get("supportEmail") ?? "",
    defaultCurrency: formData.get("defaultCurrency"),
    removeLogo: formData.get("removeLogo") === "1",
  });
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  const logo = formData.get("logo");
  try {
    await saveIdentity(parsed.data, logo instanceof File ? logo : null, auditActor(ctx), await getRequestMeta());
  } catch (error) {
    if (error instanceof IdentityError) return fail(error.message, { [error.field]: error.message });
    throw error;
  }
  return ok(undefined, "Site identity saved.");
}

export async function saveEmailSettingsAction(input: unknown): Promise<ActionResult> {
  const ctx = await requireAdmin({ next: PATH });
  const parsed = emailFormSchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  const current = (await getSettings()).email;
  const v = parsed.data;
  let email: EmailSettings;
  if (v.provider === "none") {
    email = { provider: "none" };
  } else if (v.provider === "resend") {
    const apiKey = v.apiKey ? seal(v.apiKey, RESEND_CONTEXT) : current.provider === "resend" ? current.apiKey : null;
    if (!apiKey) return fail("Enter your Resend API key.", { apiKey: "Required" });
    email = { provider: "resend", from: v.from, apiKey };
  } else {
    const password = v.password ? seal(v.password, SMTP_CONTEXT) : current.provider === "smtp" ? current.password : undefined;
    email = { provider: "smtp", from: v.from, host: v.host, port: v.port, secure: v.secure, user: v.user || undefined, password };
  }
  await updateSettings({ email }, auditActor(ctx), await getRequestMeta(), "settings.email_update");
  return ok(undefined, email.provider === "none" ? "Email delivery turned off." : "Email settings saved. Send a test to check them.");
}

export async function sendTestEmailAction(): Promise<ActionResult> {
  const ctx = await requireAdmin({ next: PATH });
  const limit = await rateLimit("email-test", ctx.user.id, LIMITS.emailTest);
  if (!limit.ok) return fail(retryMessage(limit));
  const settings = await readSettingsFresh();
  const sender = getEmailSender(settings.email);
  if (!sender) return fail("Email delivery is not configured.");
  try {
    await sender.send({
      to: ctx.user.email,
      subject: `${settings.siteName}: test email`,
      text: `This is a test email from ${settings.siteName}. Email delivery works.`,
    });
  } catch (error) {
    logger.warn({ err: error }, "test email failed");
    const detail = error instanceof Error ? scrubString(error.message).slice(0, 300) : "unknown error";
    return fail(`The test email could not be sent: ${detail}`);
  }
  await recordAudit({ actor: auditActor(ctx), action: "settings.email_test_sent", ...(await getRequestMeta()) });
  return ok(undefined, `Test email sent to ${ctx.user.email}.`);
}

export async function saveSignInOptionsAction(input: unknown): Promise<ActionResult> {
  const ctx = await requireAdmin({ next: PATH });
  const parsed = signInFormSchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  const v = parsed.data;
  const current = await getSettings();

  const googleClientSecret = v.clearGoogle
    ? null
    : v.googleClientSecret
      ? seal(v.googleClientSecret, GOOGLE_SECRET_CONTEXT)
      : current.googleClientSecret;
  const googleClientId = v.clearGoogle ? null : v.googleClientId || null;
  if (googleClientId && !googleClientSecret) return fail("Enter the Google client secret.", { googleClientSecret: "Required" });
  if (!googleClientId && googleClientSecret && !v.clearGoogle) return fail("Enter the Google client ID.", { googleClientId: "Required" });

  const turnstileSecret = v.clearTurnstile
    ? null
    : v.turnstileSecret
      ? seal(v.turnstileSecret, TURNSTILE_CONTEXT)
      : current.turnstileSecret;
  const turnstileSiteKey = v.clearTurnstile ? null : v.turnstileSiteKey || null;
  if (turnstileSiteKey && !turnstileSecret) return fail("Enter the Turnstile secret key.", { turnstileSecret: "Required" });

  await updateSettings(
    { googleClientId, googleClientSecret, turnstileSiteKey, turnstileSecret },
    auditActor(ctx),
    await getRequestMeta(),
    "settings.sign_in_options_update",
  );
  return ok(undefined, "Sign-in options saved.");
}

/** Operator details and extra text for /privacy and /terms (BP §9). */
export async function saveLegalAction(input: unknown): Promise<ActionResult> {
  const ctx = await requireAdmin({ next: PATH });
  const parsed = legalSchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  await updateSettings({ legal: parsed.data }, auditActor(ctx), await getRequestMeta(), "settings.legal");
  return ok(undefined, "Privacy and terms saved.");
}

/**
 * Mailbox import (BP §6A.3): the Microsoft Entra app for Outlook, and (owner only)
 * whether administrators may view imported mail. Gmail reuses the Google client above.
 */
export async function saveMailboxImportAction(input: unknown): Promise<ActionResult> {
  const ctx = await requireAdmin({ next: PATH });
  const parsed = mailboxImportFormSchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  const v = parsed.data;
  const current = await getSettings();
  const microsoftClientSecret = v.clearMicrosoft
    ? null
    : v.microsoftClientSecret
      ? seal(v.microsoftClientSecret, MICROSOFT_SECRET_CONTEXT)
      : current.microsoftClientSecret;
  const microsoftClientId = v.clearMicrosoft ? null : v.microsoftClientId || null;
  if (microsoftClientId && !microsoftClientSecret) return fail("Enter the Microsoft client secret.", { microsoftClientSecret: "Required" });
  if (!microsoftClientId && microsoftClientSecret && !v.clearMicrosoft) return fail("Enter the Microsoft client ID.", { microsoftClientId: "Required" });
  // Only the owner decides whether admins can read users' imported mail (like key reveal, BP §5.3).
  if (v.adminMailVisibility !== current.adminMailVisibility && ctx.user.role !== "owner") return fail("Only the site owner can change who can view imported mail.");
  await updateSettings(
    { microsoftClientId, microsoftClientSecret, microsoftTenant: v.microsoftTenant || "common", adminMailVisibility: v.adminMailVisibility },
    auditActor(ctx),
    await getRequestMeta(),
    "settings.mailbox_import_update",
  );
  return ok(undefined, "Mailbox import settings saved.");
}

/** Upload limits for the documents library (SPEC §J.1). */
export async function saveDocumentSettingsAction(input: unknown): Promise<ActionResult> {
  const ctx = await requireAdmin({ next: PATH });
  const parsed = documentSettingsFormSchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  await updateSettings({ documents: parsed.data }, auditActor(ctx), await getRequestMeta(), "settings.documents_update");
  return ok(undefined, "Document limits saved.");
}
