"use server";

import { auditActor, requireAdmin } from "@/lib/auth/guards";
import { CREDIT_ACTIONS, type CreditAction } from "@/lib/credits/constants";
import { costsFormSchema } from "@/lib/credits/schemas";
import { parseCreditSettings } from "@/lib/credits/settings";
import { fail, ok, zodFieldErrors, type ActionResult } from "@/lib/forms/result";
import { getRequestMeta } from "@/lib/request";
import { readSettingsFresh, updateSettings } from "@/lib/settings";

/** Admin → Credits: the credit cost of each AI action (SPEC §M.1). Blank means free. */
export async function saveCostsAction(input: unknown): Promise<ActionResult> {
  const ctx = await requireAdmin({ next: "/dashboard/admin/credits" });
  const parsed = costsFormSchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  const costs: Partial<Record<CreditAction, number>> = {};
  for (const a of CREDIT_ACTIONS) if (parsed.data[a] !== "") costs[a] = Math.round(Number(parsed.data[a]) * 100) / 100;
  const current = parseCreditSettings((await readSettingsFresh()).credits);
  await updateSettings({ credits: { ...current, costs } }, auditActor(ctx), await getRequestMeta(), "credits.costs_update");
  return ok(undefined, "Credit costs saved.");
}
