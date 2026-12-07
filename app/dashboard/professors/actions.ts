"use server";

import { eq } from "drizzle-orm";
import { resolveClient } from "@/lib/ai/client";
import { CreditError, reserve } from "@/lib/credits";
import { planAllowances, runsToday } from "@/lib/plans";
import { db } from "@/lib/db";
import { researchRuns } from "@/lib/db/schema";

import { featureAllowed, featureOffMessage } from "@/lib/access/features";
import { AiUnavailableError } from "@/lib/ai/client";
import { recordAudit } from "@/lib/audit";
import { auditActor, requireUser } from "@/lib/auth/guards";
import { createProfessorRun, dismissProfResult, saveProfResult } from "@/lib/discovery/professors";
import { fail, ok, zodFieldErrors, type ActionResult } from "@/lib/forms/result";
import { enqueueRun } from "@/lib/jobs/dispatch";
import { logger } from "@/lib/logger";
import {
  ProfessorError,
  addEmailWithSource,
  addOutreachNote,
  createPrivateProfessor,
  deletePrivateProfessor,
  getProfessor,
  markSent,
  recordReply,
  saveProfessor,
  setOutreachStatus,
  unsaveProfessor,
  updateOutreach,
  updatePrivateProfessor,
} from "@/lib/professors";
import { createProfReport } from "@/lib/professors/admin";
import type { OutreachTab } from "@/lib/professors/constants";
import { DoNotEmailError, deleteDraft, generateDraft, rewriteDraft, updateDraft } from "@/lib/professors/drafts";
import { recheckProfessor } from "@/lib/professors/recheck";
import {
  addEmailSchema,
  draftEditSchema,
  draftRequestSchema,
  draftRewriteSchema,
  markSentSchema,
  noteSchema,
  outreachStatusSchema,
  outreachUpdateSchema,
  profDismissSchema,
  profReportSchema,
  profRunRequestSchema,
  profSuggestSchema,
  professorFormSchema,
  replySchema,
} from "@/lib/professors/schemas";
import { getProfile } from "@/lib/profile";
import { LIMITS, rateLimit, retryMessage } from "@/lib/rate-limit";
import { getRequestMeta } from "@/lib/request";
import { RunError, cancelRun } from "@/lib/research/runs";

const CHECK = "Check the highlighted fields.";
const NEXT = "/dashboard/professors";
const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);

function known(error: unknown): string | null {
  if (error instanceof ProfessorError || error instanceof RunError) return error.message;
  if (error instanceof AiUnavailableError) return error.userMessage;
  if (error instanceof CreditError) return error.message;
  return null;
}

async function guard<T>(fn: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await fn();
  } catch (error) {
    const msg = known(error);
    if (msg) return fail(msg);
    if ((error as { digest?: string }).digest?.startsWith("NEXT_")) throw error;
    logger.error({ err: error }, "professor action failed");
    return fail("Something went wrong. Try again.");
  }
}

// --- Discovery -------------------------------------------------------------------------------------

export async function startProfRunAction(input: unknown): Promise<ActionResult<{ runId: string }>> {
  const ctx = await requireUser({ next: NEXT });
  return guard(async () => {
    if (!featureAllowed(ctx.settings.featureFlags, "professor_finding", ctx.isAdmin)) return fail(featureOffMessage(ctx.settings.featureFlags, "professor_finding"));
    const parsed = profRunRequestSchema.safeParse(input);
    if (!parsed.success) return fail(CHECK, zodFieldErrors(parsed.error.issues));
    const limit = await rateLimit("discovery", ctx.user.id, LIMITS.discoveryRun);
    if (!limit.ok) return fail(retryMessage(limit));
    const profile = await getProfile(ctx.user.id);
    if (!profile.onboardedAt) return fail("Finish setting up your profile first: the search uses your research interests.");
    const { mode, hint, countries, topics, recruitingOnly } = parsed.data;
    const allow = await planAllowances(ctx.user.id);
    if (mode === "deep" && !allow.deepDiscovery) return fail(`Deep searches are not included in your ${allow.planName ?? "current"} plan. Use a quick search, or choose another plan.`);
    if (allow.maxRunsPerDay !== null && (await runsToday(ctx.user.id)) >= allow.maxRunsPerDay) return fail(`Your plan allows ${allow.maxRunsPerDay} searches a day. Try again tomorrow.`);
    const client = await resolveClient(ctx.user.id, "professor_finding");
    const runId = await createProfessorRun(ctx.user.id, { mode, hint, filters: { countries, topics, recruitingOnly } });
    try {
      await reserve(ctx.user.id, mode === "deep" ? "professor_deep" : "professor_quick", client.keySource, { ref: `run:${runId}` });
    } catch (error) {
      await db.delete(researchRuns).where(eq(researchRuns.id, runId));
      throw error;
    }
    await recordAudit({ actor: auditActor(ctx), action: "professor_discovery.started", targetType: "research_run", targetId: runId, diff: { mode }, ...(await getRequestMeta()) });
    await enqueueRun(runId);
    return ok({ runId }, "Search started. You can leave this page; you'll get a notification when it's done.");
  });
}

export async function cancelProfRunAction(runId: string): Promise<ActionResult> {
  const ctx = await requireUser({ next: NEXT });
  if (!isUuid(runId)) return fail("Unknown run.");
  const done = await cancelRun(ctx.user.id, runId);
  return done ? ok(undefined, "Stopping at the next step…") : fail("This run is not running.");
}

export async function saveProfResultAction(runId: string, index: number): Promise<ActionResult<{ professorId: string }>> {
  const ctx = await requireUser({ next: NEXT });
  if (!isUuid(runId) || !Number.isInteger(index) || index < 0) return fail("Unknown result.");
  return guard(async () => {
    const r = await saveProfResult(ctx.user.id, runId, index);
    return ok({ professorId: r.professorId }, r.already ? "Already saved." : "Saved to To contact.");
  });
}

export async function dismissProfResultAction(runId: string, index: number, input: unknown): Promise<ActionResult> {
  const ctx = await requireUser({ next: NEXT });
  if (!isUuid(runId) || !Number.isInteger(index) || index < 0) return fail("Unknown result.");
  const parsed = profDismissSchema.safeParse(input ?? {});
  if (!parsed.success) return fail("Pick a reason.");
  return guard(async () => {
    await dismissProfResult(ctx.user.id, runId, index, parsed.data.reason || null);
    return ok(undefined, "Dismissed. They won't be suggested again.");
  });
}

export async function bulkProfResultsAction(runId: string, indexes: number[], action: "save" | "dismiss"): Promise<ActionResult<{ count: number }>> {
  const ctx = await requireUser({ next: NEXT });
  if (!isUuid(runId) || !Array.isArray(indexes) || indexes.length > 100 || !indexes.every((i) => Number.isInteger(i) && i >= 0)) return fail("Unknown results.");
  if (action !== "save" && action !== "dismiss") return fail("Unknown action.");
  return guard(async () => {
    let count = 0;
    for (const i of indexes) {
      if (action === "save") await saveProfResult(ctx.user.id, runId, i);
      else await dismissProfResult(ctx.user.id, runId, i, null);
      count++;
    }
    return ok({ count }, action === "save" ? `Saved ${count}.` : `Dismissed ${count}.`);
  });
}

// --- Records -----------------------------------------------------------------------------------------

export async function saveProfessorAction(professorId: string): Promise<ActionResult<{ outreachId: string }>> {
  const ctx = await requireUser({ next: NEXT });
  if (!isUuid(professorId)) return fail("Unknown professor.");
  return guard(async () => {
    if (!(await getProfessor(ctx.user.id, professorId))) return fail("Unknown professor.");
    const r = await saveProfessor(ctx.user.id, professorId);
    return ok({ outreachId: r.outreachId }, r.already ? "Already saved." : "Saved to To contact.");
  });
}

export async function unsaveProfessorAction(outreachId: string): Promise<ActionResult> {
  const ctx = await requireUser({ next: NEXT });
  if (!isUuid(outreachId)) return fail("Unknown item.");
  return guard(async () => {
    await unsaveProfessor(ctx.user.id, outreachId);
    return ok(undefined, "Removed from your list. Its notes and history were deleted.");
  });
}

export async function createProfessorAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  const ctx = await requireUser({ next: `${NEXT}/new` });
  const parsed = professorFormSchema.safeParse(input);
  if (!parsed.success) return fail(CHECK, zodFieldErrors(parsed.error.issues));
  return guard(async () => {
    const r = await createPrivateProfessor(ctx.user.id, parsed.data);
    await saveProfessor(ctx.user.id, r.id);
    return ok({ id: r.id }, r.existed ? "You already added this professor." : "Added to To contact.");
  });
}

export async function updateProfessorAction(id: string, input: unknown): Promise<ActionResult<{ id: string }>> {
  const ctx = await requireUser({ next: NEXT });
  if (!isUuid(id)) return fail("Unknown professor.");
  const parsed = professorFormSchema.safeParse(input);
  if (!parsed.success) return fail(CHECK, zodFieldErrors(parsed.error.issues));
  return guard(async () => {
    await updatePrivateProfessor(ctx.user.id, id, parsed.data);
    return ok({ id }, "Saved.");
  });
}

export async function deleteProfessorAction(id: string): Promise<ActionResult> {
  const ctx = await requireUser({ next: NEXT });
  if (!isUuid(id)) return fail("Unknown professor.");
  const done = await deletePrivateProfessor(ctx.user.id, id);
  return done ? ok(undefined, "Deleted.") : fail("You can only delete professors you added yourself.");
}

export async function addEmailAction(professorId: string, input: unknown): Promise<ActionResult<{ state: string }>> {
  const ctx = await requireUser({ next: NEXT });
  if (!isUuid(professorId)) return fail("Unknown professor.");
  const parsed = addEmailSchema.safeParse(input);
  if (!parsed.success) return fail(CHECK, zodFieldErrors(parsed.error.issues));
  return guard(async () => {
    const limit = await rateLimit("add-email", ctx.user.id, LIMITS.addEmail);
    if (!limit.ok) return fail(retryMessage(limit));
    const r = await addEmailWithSource(ctx.user.id, professorId, parsed.data.email, parsed.data.sourceUrl);
    return ok({ state: r.state }, r.state === "verified" ? "Found on that page: saved as verified." : "Saved as unverified: the address was not found on that page.");
  });
}

export async function recheckProfessorAction(professorId: string): Promise<ActionResult> {
  const ctx = await requireUser({ next: NEXT });
  if (!isUuid(professorId)) return fail("Unknown professor.");
  return guard(async () => {
    if (!(await getProfessor(ctx.user.id, professorId, { isAdmin: ctx.isAdmin }))) return fail("Unknown professor.");
    const user = await rateLimit("recheck-user", ctx.user.id, LIMITS.recheckUser);
    if (!user.ok) return fail(retryMessage(user));
    const item = await rateLimit("recheck-prof", professorId, LIMITS.recheckItem);
    if (!item.ok) return fail(`This professor was checked recently. Try again in ${Math.max(1, Math.ceil(item.retryAfterSeconds / 60))} minutes.`);
    const r = await recheckProfessor(professorId);
    return ok(undefined, r.changes.length ? r.changes.join(" ") : "Checked: nothing changed.");
  });
}

export async function reportProfessorAction(professorId: string, input: unknown): Promise<ActionResult> {
  const ctx = await requireUser({ next: NEXT });
  if (!isUuid(professorId)) return fail("Unknown professor.");
  const parsed = profReportSchema.safeParse(input);
  if (!parsed.success) return fail(CHECK, zodFieldErrors(parsed.error.issues));
  return guard(async () => {
    const limit = await rateLimit("report", ctx.user.id, LIMITS.report);
    if (!limit.ok) return fail(retryMessage(limit));
    await createProfReport(ctx.user.id, professorId, "problem", { reason: parsed.data.reason, note: parsed.data.note || null });
    return ok(undefined, "Thanks. An administrator will review it.");
  });
}

export async function suggestProfEditAction(professorId: string, input: unknown): Promise<ActionResult> {
  const ctx = await requireUser({ next: NEXT });
  if (!isUuid(professorId)) return fail("Unknown professor.");
  const parsed = profSuggestSchema.safeParse(input);
  if (!parsed.success) return fail(CHECK, zodFieldErrors(parsed.error.issues));
  return guard(async () => {
    const limit = await rateLimit("report", ctx.user.id, LIMITS.report);
    if (!limit.ok) return fail(retryMessage(limit));
    await createProfReport(ctx.user.id, professorId, "edit", { field: parsed.data.field, value: parsed.data.value, sourceUrl: parsed.data.sourceUrl });
    return ok(undefined, "Thanks. An administrator will check the source and apply it.");
  });
}

export async function suggestProfCatalogAction(professorId: string): Promise<ActionResult> {
  const ctx = await requireUser({ next: NEXT });
  if (!isUuid(professorId)) return fail("Unknown professor.");
  return guard(async () => {
    await createProfReport(ctx.user.id, professorId, "catalog", {});
    return ok(undefined, "Sent for review. If approved, it becomes visible to everyone.");
  });
}

// --- Outreach ------------------------------------------------------------------------------------------

export async function setStatusAction(outreachId: string, input: unknown): Promise<ActionResult<{ tab: OutreachTab }>> {
  const ctx = await requireUser({ next: NEXT });
  if (!isUuid(outreachId)) return fail("Unknown item.");
  const parsed = outreachStatusSchema.safeParse(input);
  if (!parsed.success) return fail("Pick a status.");
  return guard(async () => {
    const r = await setOutreachStatus(ctx.user.id, outreachId, parsed.data.status, parsed.data.note);
    return ok({ tab: r.tab }, "Status changed.");
  });
}

export async function updateOutreachAction(outreachId: string, input: unknown): Promise<ActionResult> {
  const ctx = await requireUser({ next: NEXT });
  if (!isUuid(outreachId)) return fail("Unknown item.");
  const parsed = outreachUpdateSchema.safeParse(input);
  if (!parsed.success) return fail(CHECK, zodFieldErrors(parsed.error.issues));
  return guard(async () => {
    await updateOutreach(ctx.user.id, outreachId, parsed.data);
    return ok(undefined, "Saved.");
  });
}

export async function addNoteAction(outreachId: string, input: unknown): Promise<ActionResult> {
  const ctx = await requireUser({ next: NEXT });
  if (!isUuid(outreachId)) return fail("Unknown item.");
  const parsed = noteSchema.safeParse(input);
  if (!parsed.success) return fail(CHECK, zodFieldErrors(parsed.error.issues));
  return guard(async () => {
    await addOutreachNote(ctx.user.id, outreachId, parsed.data.text);
    return ok(undefined, "Note added.");
  });
}

export async function recordReplyAction(outreachId: string, input: unknown): Promise<ActionResult> {
  const ctx = await requireUser({ next: NEXT });
  if (!isUuid(outreachId)) return fail("Unknown item.");
  const parsed = replySchema.safeParse(input);
  if (!parsed.success) return fail(CHECK, zodFieldErrors(parsed.error.issues));
  return guard(async () => {
    await recordReply(ctx.user.id, outreachId, parsed.data);
    return ok(undefined, "Reply recorded.");
  });
}

export async function markSentAction(professorId: string, input: unknown, draftId: string | null = null): Promise<ActionResult<{ followUpAt: string }>> {
  const ctx = await requireUser({ next: NEXT });
  if (!isUuid(professorId) || (draftId !== null && !isUuid(draftId))) return fail("Unknown professor.");
  const parsed = markSentSchema.safeParse(input);
  if (!parsed.success) return fail(CHECK, zodFieldErrors(parsed.error.issues));
  return guard(async () => {
    const r = await markSent(ctx.user.id, professorId, parsed.data, draftId);
    return ok({ followUpAt: r.followUpAt.toISOString() }, "Marked as sent. A follow-up reminder is set.");
  });
}

// --- Drafts ----------------------------------------------------------------------------------------------

export async function generateDraftAction(professorId: string, input: unknown): Promise<ActionResult<{ draftId: string } | { confirm: string }>> {
  const ctx = await requireUser({ next: NEXT });
  if (!isUuid(professorId)) return fail("Unknown professor.");
  const parsed = draftRequestSchema.safeParse(input);
  if (!parsed.success) return fail(CHECK, zodFieldErrors(parsed.error.issues));
  try {
    const limit = await rateLimit("draft", ctx.user.id, LIMITS.draft);
    if (!limit.ok) return fail(retryMessage(limit));
    const d = await generateDraft(ctx.user.id, professorId, parsed.data);
    return ok({ draftId: d.id }, "Draft ready. Read it and change anything before you send it.");
  } catch (error) {
    if (error instanceof DoNotEmailError) return ok({ confirm: error.message });
    return guard(async () => {
      throw error;
    });
  }
}

export async function updateDraftAction(draftId: string, input: unknown): Promise<ActionResult> {
  const ctx = await requireUser({ next: NEXT });
  if (!isUuid(draftId)) return fail("Unknown draft.");
  const parsed = draftEditSchema.safeParse(input);
  if (!parsed.success) return fail(CHECK, zodFieldErrors(parsed.error.issues));
  return guard(async () => {
    await updateDraft(ctx.user.id, draftId, parsed.data);
    return ok(undefined, "Draft saved.");
  });
}

export async function rewriteDraftAction(draftId: string, input: unknown): Promise<ActionResult<{ subject: string; body: string }>> {
  const ctx = await requireUser({ next: NEXT });
  if (!isUuid(draftId)) return fail("Unknown draft.");
  const parsed = draftRewriteSchema.safeParse(input);
  if (!parsed.success) return fail("Pick a rewrite.");
  return guard(async () => {
    const limit = await rateLimit("draft", ctx.user.id, LIMITS.draft);
    if (!limit.ok) return fail(retryMessage(limit));
    const d = await rewriteDraft(ctx.user.id, draftId, parsed.data.kind, parsed.data.language);
    return ok({ subject: d.subject, body: d.body }, "Rewritten.");
  });
}

export async function deleteDraftAction(draftId: string): Promise<ActionResult> {
  const ctx = await requireUser({ next: NEXT });
  if (!isUuid(draftId)) return fail("Unknown draft.");
  return guard(async () => {
    await deleteDraft(ctx.user.id, draftId);
    return ok(undefined, "Draft deleted.");
  });
}
