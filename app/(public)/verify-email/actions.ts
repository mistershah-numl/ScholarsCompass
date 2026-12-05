"use server";

import { redirect } from "next/navigation";
import { AccountActionError, confirmEmailChange } from "@/lib/account";
import { recordAudit } from "@/lib/audit";
import { invalidateUserSessions } from "@/lib/auth/sessions";
import { fail, type ActionResult } from "@/lib/forms/result";
import { LIMITS, rateLimit, retryMessage } from "@/lib/rate-limit";
import { getRequestMeta } from "@/lib/request";

export async function confirmEmailChangeAction(token: unknown): Promise<ActionResult | void> {
  if (typeof token !== "string" || token.length < 20 || token.length > 200) return fail("This confirmation link is invalid.");
  const meta = await getRequestMeta();
  const limit = await rateLimit("email-confirm", meta.ip ?? "unknown", LIMITS.passwordReset);
  if (!limit.ok) return fail(retryMessage(limit));
  try {
    const change = await confirmEmailChange(token);
    // Sessions are tied to the identity that signed in; start fresh with the new address.
    await invalidateUserSessions(change.userId);
    await recordAudit({
      actor: { id: change.userId, email: change.newEmail },
      action: "account.email_changed",
      targetType: "user",
      targetId: change.userId,
      diff: { email: { from: change.oldEmail, to: change.newEmail } },
      ...meta,
    });
  } catch (error) {
    if (error instanceof AccountActionError) return fail(error.message);
    throw error;
  }
  redirect("/login?email=changed");
}
