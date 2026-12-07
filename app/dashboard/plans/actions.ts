"use server";

import { z } from "zod";
import { featureAllowed, featureOffMessage } from "@/lib/access/features";
import { requireUser } from "@/lib/auth/guards";
import { fail, ok, type ActionResult } from "@/lib/forms/result";
import { PlanError, startPayment } from "@/lib/plans";

/** Step 2 of buying a plan: a payment request with a stable reference (SPEC §M.3). */
export async function startPaymentAction(planId: string): Promise<ActionResult<{ id: string }>> {
  const ctx = await requireUser();
  if (!z.string().uuid().safeParse(planId).success) return fail("Not found.");
  if (!featureAllowed(ctx.settings.featureFlags, "payments", ctx.isAdmin)) return fail(featureOffMessage(ctx.settings.featureFlags, "payments"));
  try {
    const p = await startPayment(ctx.user.id, planId);
    return ok({ id: p.id });
  } catch (error) {
    if (error instanceof PlanError) return fail(error.message);
    throw error;
  }
}
