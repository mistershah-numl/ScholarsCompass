"use server";

import { recordAudit } from "@/lib/audit";
import { FreshMfaRequiredError, assertFreshMfa, auditActor, requireAdmin } from "@/lib/auth/guards";
import { fail, needsFreshMfa, ok, zodFieldErrors, type ActionResult } from "@/lib/forms/result";
import { OpportunityError } from "@/lib/opportunities";
import { adminDeleteOpportunity, adminUpdateOpportunity, applySuggestedEdit, mergeOpportunities, publishToCatalog, resolveReport } from "@/lib/opportunities/admin";
import { recheckOpportunity } from "@/lib/opportunities/link-check";
import { opportunityFormSchema } from "@/lib/opportunities/schemas";
import { getRequestMeta } from "@/lib/request";

const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);

async function wrap<T>(fn: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof FreshMfaRequiredError) return needsFreshMfa();
    if (error instanceof OpportunityError) return fail(error.message);
    throw error;
  }
}

export async function resolveReportAction(reportId: string, outcome: "resolved" | "dismissed"): Promise<ActionResult> {
  const ctx = await requireAdmin();
  if (!isUuid(reportId) || (outcome !== "resolved" && outcome !== "dismissed")) return fail("Unknown report.");
  return wrap(async () => {
    const row = await resolveReport(reportId, ctx.user.id, outcome);
    if (!row) return fail("This report was already handled.");
    await recordAudit({ actor: auditActor(ctx), action: `catalog.report_${outcome}`, targetType: "opportunity", targetId: row.opportunityId, diff: { reportId }, ...(await getRequestMeta()) });
    return ok(undefined, outcome === "resolved" ? "Marked as resolved." : "Dismissed.");
  });
}

export async function applyEditAction(reportId: string): Promise<ActionResult> {
  const ctx = await requireAdmin();
  if (!isUuid(reportId)) return fail("Unknown report.");
  return wrap(async () => {
    await applySuggestedEdit(reportId, ctx.user.id);
    await recordAudit({ actor: auditActor(ctx), action: "catalog.edit_applied", targetType: "opportunity_report", targetId: reportId, ...(await getRequestMeta()) });
    return ok(undefined, "Edit applied and recorded in the item's history.");
  });
}

export async function publishAction(opportunityId: string, reportId?: string): Promise<ActionResult> {
  const ctx = await requireAdmin();
  if (!isUuid(opportunityId)) return fail("Unknown opportunity.");
  return wrap(async () => {
    const r = await publishToCatalog(opportunityId, ctx.user.id);
    if (reportId && isUuid(reportId)) await resolveReport(reportId, ctx.user.id, "resolved");
    await recordAudit({ actor: auditActor(ctx), action: "catalog.published", targetType: "opportunity", targetId: r.id, diff: { from: opportunityId, merged: r.merged }, ...(await getRequestMeta()) });
    return ok(undefined, r.merged ? "The catalog already had it; the two were merged." : "Published to the catalog.");
  });
}

export async function mergeAction(keepId: string, removeId: string): Promise<ActionResult> {
  const ctx = await requireAdmin();
  if (!isUuid(keepId) || !isUuid(removeId)) return fail("Enter two record IDs.");
  return wrap(async () => {
    const r = await mergeOpportunities(keepId, removeId, ctx.user.id);
    await recordAudit({ actor: auditActor(ctx), action: "catalog.merged", targetType: "opportunity", targetId: keepId, diff: { removed: removeId, movedSaves: r.movedSaves }, ...(await getRequestMeta()) });
    return ok(undefined, `Merged. ${r.movedSaves} saved item(s) moved to the kept record.`);
  });
}

export async function adminRecheckAction(opportunityId: string): Promise<ActionResult> {
  await requireAdmin();
  if (!isUuid(opportunityId)) return fail("Unknown opportunity.");
  const r = await recheckOpportunity(opportunityId);
  return ok(undefined, r.message);
}

export async function adminDeleteAction(opportunityId: string): Promise<ActionResult> {
  const ctx = await requireAdmin();
  if (!isUuid(opportunityId)) return fail("Unknown opportunity.");
  return wrap(async () => {
    assertFreshMfa(ctx);
    const r = await adminDeleteOpportunity(opportunityId);
    await recordAudit({ actor: auditActor(ctx), action: "catalog.deleted", targetType: "opportunity", targetId: opportunityId, diff: { removedSaves: r.removedSaves }, ...(await getRequestMeta()) });
    return ok(undefined, `Deleted, along with ${r.removedSaves} user save(s).`);
  });
}

export async function adminUpdateAction(id: string, input: unknown): Promise<ActionResult<{ id: string }>> {
  const ctx = await requireAdmin();
  if (!isUuid(id)) return fail("Unknown opportunity.");
  const parsed = opportunityFormSchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  return wrap(async () => {
    await adminUpdateOpportunity(id, parsed.data, ctx.user.id);
    await recordAudit({ actor: auditActor(ctx), action: "catalog.edited", targetType: "opportunity", targetId: id, ...(await getRequestMeta()) });
    return ok({ id }, "Saved.");
  });
}
