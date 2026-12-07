"use server";

import { z } from "zod";
import { recordAudit } from "@/lib/audit";
import { auditActor, requireAdmin } from "@/lib/auth/guards";
import { parseCreditSettings } from "@/lib/credits/settings";
import { fail, ok, zodFieldErrors, type ActionResult } from "@/lib/forms/result";
import { deleteAccount, deletePlan, getPlan, savePlan } from "@/lib/plans";
import { planFormSchema, planSettingsSchema } from "@/lib/plans/schemas";
import { getRequestMeta } from "@/lib/request";
import { readSettingsFresh, updateSettings } from "@/lib/settings";

const PATH = "/dashboard/admin/plans";
const uuid = z.string().uuid();

export async function savePlanAction(id: string | null, input: unknown): Promise<ActionResult<{ id: string }>> {
  const ctx = await requireAdmin({ next: PATH });
  if (id !== null && !uuid.safeParse(id).success) return fail("Not found.");
  const parsed = planFormSchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  const d = parsed.data;
  const saved = await savePlan(id, {
    name: d.name,
    description: d.description || null,
    active: d.active,
    sortOrder: d.sortOrder,
    priceAmount: d.priceAmount,
    currency: d.currency,
    durationDays: d.durationDays ?? null,
    creditsGeneral: d.creditsGeneral,
    creditsCoach: d.creditsCoach,
    storageQuotaMb: d.storageQuotaMb ?? null,
    deepDiscovery: d.deepDiscovery,
    autoRecommendations: d.autoRecommendations,
    maxRunsPerDay: d.maxRunsPerDay ?? null,
    recommended: d.recommended,
  });
  await recordAudit({ actor: auditActor(ctx), action: id ? "plan.updated" : "plan.created", targetType: "plan", targetId: saved, diff: d, ...(await getRequestMeta()) });
  return ok({ id: saved }, "Plan saved.");
}

export async function deletePlanAction(id: string): Promise<ActionResult> {
  const ctx = await requireAdmin({ next: PATH });
  if (!uuid.safeParse(id).success || !(await getPlan(id))) return fail("Not found.");
  const r = await deletePlan(id);
  await recordAudit({ actor: auditActor(ctx), action: `plan.${r}`, targetType: "plan", targetId: id, ...(await getRequestMeta()) });
  return ok(undefined, r === "deleted" ? "Plan deleted." : "The plan has payments or users, so it was deactivated instead.");
}

export async function deactivateAccountAction(id: string): Promise<ActionResult> {
  const ctx = await requireAdmin({ next: PATH });
  if (!uuid.safeParse(id).success) return fail("Not found.");
  await deleteAccount(id);
  await recordAudit({ actor: auditActor(ctx), action: "payments.account_deactivated", targetType: "receiving_account", targetId: id, ...(await getRequestMeta()) });
  return ok(undefined, "Account deactivated.");
}

export async function savePlanSettingsAction(input: unknown): Promise<ActionResult> {
  const ctx = await requireAdmin({ next: PATH });
  const parsed = planSettingsSchema.safeParse(input);
  if (!parsed.success) return fail("Check the fields.");
  if (parsed.data.defaultPlanId && !(await getPlan(parsed.data.defaultPlanId))) return fail("That plan doesn't exist.");
  const current = parseCreditSettings((await readSettingsFresh()).credits);
  await updateSettings(
    { credits: { ...current, defaultPlanId: parsed.data.defaultPlanId || null, expireUnusedAtPlanEnd: parsed.data.expireUnusedAtPlanEnd, exchangeNote: parsed.data.exchangeNote } },
    auditActor(ctx),
    await getRequestMeta(),
    "plans.settings_update",
  );
  return ok(undefined, "Saved.");
}
