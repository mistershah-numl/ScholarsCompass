"use server";

import { recordAudit } from "@/lib/audit";
import { FreshMfaRequiredError, assertFreshMfa, auditActor, requireAdmin } from "@/lib/auth/guards";
import { fail, needsFreshMfa, ok, zodFieldErrors, type ActionResult } from "@/lib/forms/result";
import { ProfessorError } from "@/lib/professors";
import { adminDeleteProfessor, adminUpdateProfessor, applyProfSuggestedEdit, mergeProfessors, publishProfessor, resolveProfReport } from "@/lib/professors/admin";
import { recheckProfessor } from "@/lib/professors/recheck";
import { professorFormSchema } from "@/lib/professors/schemas";
import { getRequestMeta } from "@/lib/request";

const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);

async function wrap<T>(fn: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof FreshMfaRequiredError) return needsFreshMfa();
    if (error instanceof ProfessorError) return fail(error.message);
    throw error;
  }
}

export async function resolveProfReportAction(reportId: string, outcome: "resolved" | "dismissed"): Promise<ActionResult> {
  const ctx = await requireAdmin();
  if (!isUuid(reportId) || (outcome !== "resolved" && outcome !== "dismissed")) return fail("Unknown report.");
  return wrap(async () => {
    const row = await resolveProfReport(reportId, ctx.user.id, outcome);
    if (!row) return fail("This report was already handled.");
    await recordAudit({ actor: auditActor(ctx), action: `catalog.professor_report_${outcome}`, targetType: "professor", targetId: row.professorId, diff: { reportId }, ...(await getRequestMeta()) });
    return ok(undefined, outcome === "resolved" ? "Marked as resolved." : "Dismissed.");
  });
}

export async function applyProfEditAction(reportId: string): Promise<ActionResult> {
  const ctx = await requireAdmin();
  if (!isUuid(reportId)) return fail("Unknown report.");
  return wrap(async () => {
    await applyProfSuggestedEdit(reportId, ctx.user.id);
    await recordAudit({ actor: auditActor(ctx), action: "catalog.professor_edit_applied", targetType: "professor_report", targetId: reportId, ...(await getRequestMeta()) });
    return ok(undefined, "Edit applied and recorded in the professor's history.");
  });
}

export async function publishProfAction(professorId: string, reportId?: string): Promise<ActionResult> {
  const ctx = await requireAdmin();
  if (!isUuid(professorId)) return fail("Unknown professor.");
  return wrap(async () => {
    const r = await publishProfessor(professorId, ctx.user.id);
    if (reportId && isUuid(reportId)) await resolveProfReport(reportId, ctx.user.id, "resolved");
    await recordAudit({ actor: auditActor(ctx), action: "catalog.professor_published", targetType: "professor", targetId: r.id, diff: { from: professorId, merged: r.merged }, ...(await getRequestMeta()) });
    return ok(undefined, r.merged ? "The catalog already had this professor; the two were merged." : "Published to the catalog.");
  });
}

export async function mergeProfAction(keepId: string, removeId: string): Promise<ActionResult> {
  const ctx = await requireAdmin();
  if (!isUuid(keepId) || !isUuid(removeId)) return fail("Enter two record IDs.");
  return wrap(async () => {
    const r = await mergeProfessors(keepId, removeId, ctx.user.id);
    await recordAudit({ actor: auditActor(ctx), action: "catalog.professor_merged", targetType: "professor", targetId: keepId, diff: { removed: removeId, movedOutreach: r.movedOutreach }, ...(await getRequestMeta()) });
    return ok(undefined, `Merged. ${r.movedOutreach} user list entr${r.movedOutreach === 1 ? "y" : "ies"} moved to the kept record.`);
  });
}

export async function adminRecheckProfAction(professorId: string): Promise<ActionResult> {
  await requireAdmin();
  if (!isUuid(professorId)) return fail("Unknown professor.");
  return wrap(async () => {
    const r = await recheckProfessor(professorId);
    return ok(undefined, r.changes.length ? r.changes.join(" ") : "Checked: nothing changed.");
  });
}

export async function adminDeleteProfAction(professorId: string): Promise<ActionResult> {
  const ctx = await requireAdmin();
  if (!isUuid(professorId)) return fail("Unknown professor.");
  return wrap(async () => {
    assertFreshMfa(ctx);
    const r = await adminDeleteProfessor(professorId);
    await recordAudit({ actor: auditActor(ctx), action: "catalog.professor_deleted", targetType: "professor", targetId: professorId, diff: { removedOutreach: r.removedOutreach }, ...(await getRequestMeta()) });
    return ok(undefined, `Deleted, along with ${r.removedOutreach} user list entr${r.removedOutreach === 1 ? "y" : "ies"}.`);
  });
}

export async function adminUpdateProfAction(id: string, input: unknown): Promise<ActionResult<{ id: string }>> {
  const ctx = await requireAdmin();
  if (!isUuid(id)) return fail("Unknown professor.");
  const parsed = professorFormSchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  return wrap(async () => {
    await adminUpdateProfessor(id, parsed.data, ctx.user.id);
    await recordAudit({ actor: auditActor(ctx), action: "catalog.professor_edited", targetType: "professor", targetId: id, ...(await getRequestMeta()) });
    return ok({ id }, "Saved.");
  });
}
