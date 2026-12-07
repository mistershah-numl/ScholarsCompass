"use server";

import { z } from "zod";
import { recordAudit } from "@/lib/audit";
import { FreshMfaRequiredError, assertFreshMfa, auditActor, requireAdmin } from "@/lib/auth/guards";
import { fail, needsFreshMfa, ok, type ActionResult } from "@/lib/forms/result";
import { approvePayment, rejectPayment, requestInfo, reversePayment } from "@/lib/plans";
import { reviewSchema } from "@/lib/plans/schemas";
import { getRequestMeta } from "@/lib/request";

const uuid = z.string().uuid();
const PATH = "/dashboard/admin/payments";

export async function approvePaymentAction(id: string): Promise<ActionResult> {
  const ctx = await requireAdmin({ next: PATH });
  if (!uuid.safeParse(id).success) return fail("Not found.");
  const r = await approvePayment(id, ctx.user.id);
  if (!r.approved) return fail("This request is not waiting for review (it may already be approved).");
  await recordAudit({ actor: auditActor(ctx), action: "payment.approved", targetType: "payment_request", targetId: id, ...(await getRequestMeta()) });
  return ok(undefined, "Approved. The plan and credits were added.");
}

export async function rejectPaymentAction(id: string, input: unknown): Promise<ActionResult> {
  const ctx = await requireAdmin({ next: PATH });
  const parsed = reviewSchema.safeParse(input);
  if (!uuid.safeParse(id).success || !parsed.success) return fail("A reason is required.", { text: "Required" });
  if (!(await rejectPayment(id, ctx.user.id, parsed.data.text))) return fail("This request is not waiting for review.");
  await recordAudit({ actor: auditActor(ctx), action: "payment.rejected", targetType: "payment_request", targetId: id, diff: { reason: parsed.data.text }, ...(await getRequestMeta()) });
  return ok(undefined, "Rejected. The user was told why.");
}

export async function requestInfoAction(id: string, input: unknown): Promise<ActionResult> {
  const ctx = await requireAdmin({ next: PATH });
  const parsed = reviewSchema.safeParse(input);
  if (!uuid.safeParse(id).success || !parsed.success) return fail("A message is required.", { text: "Required" });
  if (!(await requestInfo(id, ctx.user.id, parsed.data.text))) return fail("Only a pending request can be asked for more information.");
  await recordAudit({ actor: auditActor(ctx), action: "payment.info_requested", targetType: "payment_request", targetId: id, ...(await getRequestMeta()) });
  return ok(undefined, "Sent. The request waits for the user's reply.");
}

/** Reversing an approval needs a fresh second factor (SPEC §M.4). */
export async function reversePaymentAction(id: string, input: unknown): Promise<ActionResult> {
  const ctx = await requireAdmin({ next: PATH });
  try {
    assertFreshMfa(ctx);
  } catch (error) {
    if (error instanceof FreshMfaRequiredError) return needsFreshMfa();
    throw error;
  }
  const parsed = reviewSchema.safeParse(input);
  if (!uuid.safeParse(id).success || !parsed.success) return fail("A reason is required.", { text: "Required" });
  if (!(await reversePayment(id, ctx.user.id, parsed.data.text))) return fail("Only an approved payment can be reversed.");
  await recordAudit({ actor: auditActor(ctx), action: "payment.reversed", targetType: "payment_request", targetId: id, diff: { reason: parsed.data.text }, ...(await getRequestMeta()) });
  return ok(undefined, "Reversed. Credits were taken back and the plan ended.");
}
