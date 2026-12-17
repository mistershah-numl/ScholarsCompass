"use server";

import { z } from "zod";
import { featureAllowed, featureOffMessage } from "@/lib/access/features";
import { AiUnavailableError } from "@/lib/ai/client";
import { recordAudit } from "@/lib/audit";
import { auditActor, requireUser, type AuthContext } from "@/lib/auth/guards";
import { CreditError } from "@/lib/credits";
import {
  CvError,
  createFromTemplate,
  deleteCv,
  deleteVersion,
  discardDraft,
  duplicateVersion,
  getCv,
  getVersion,
  renameCv,
  renameVersion,
  saveDraft,
  saveDraftAsVersion,
  sentEmailsUsing,
  setVersionAsDefaultCv,
} from "@/lib/cv";
import { shortenToFit, tailorCv } from "@/lib/cv/ai";
import { parseTarget, statementCreateSchema, tailorSchema, templateSchema } from "@/lib/cv/schemas";
import { DocumentError } from "@/lib/documents";
import { fail, ok, zodFieldErrors, type ActionResult } from "@/lib/forms/result";
import { enqueueCvCompile, enqueueCvRepair } from "@/lib/jobs/dispatch";
import { isLatexWorkerConfigured } from "@/lib/latex/health";
import { LIMITS, rateLimit, retryMessage } from "@/lib/rate-limit";
import { getRequestMeta } from "@/lib/request";
import { StatementError, createStatement, deleteStatement, generateOutline, generateStatementText, saveEditedVersion, updateStatementMeta } from "@/lib/statements";

const uuid = z.string().uuid();

function failure(error: unknown): ActionResult<never> {
  if (error instanceof CvError || error instanceof StatementError || error instanceof CreditError || error instanceof DocumentError) return fail(error.message);
  if (error instanceof AiUnavailableError) return fail(error.userMessage);
  throw error;
}

async function aiGate(ctx: AuthContext): Promise<ActionResult<never> | null> {
  if (!featureAllowed(ctx.settings.featureFlags, "cv_tailoring", ctx.isAdmin)) return fail(featureOffMessage(ctx.settings.featureFlags, "cv_tailoring"));
  const limit = await rateLimit("draft", ctx.user.id, LIMITS.draft);
  return limit.ok ? null : fail(retryMessage(limit));
}

export async function createFromTemplateAction(input: unknown): Promise<ActionResult<{ cvId: string; number: number }>> {
  const ctx = await requireUser();
  const parsed = templateSchema.safeParse(input);
  if (!parsed.success) return fail("Pick a template.");
  try {
    const v = await createFromTemplate(ctx.user.id, parsed.data.template, parsed.data.asBase);
    await enqueueCvCompile(v.id);
    return ok({ cvId: v.cvId, number: v.number }, isLatexWorkerConfigured() ? "CV created from your profile. It is compiling." : "CV created from your profile. PDF compiling is not set up on this site yet, so you can edit the LaTeX but not compile it.");
  } catch (error) {
    return failure(error);
  }
}

export async function saveDraftAction(cvId: string, basedOn: number, files: Record<string, string>): Promise<ActionResult> {
  const ctx = await requireUser();
  if (!uuid.safeParse(cvId).success || !Number.isInteger(basedOn)) return fail("Not found.");
  const parsed = z.record(z.string().max(120), z.string().max(500_000)).safeParse(files);
  if (!parsed.success) return fail("The file is too large.");
  try {
    await saveDraft(ctx.user.id, cvId, basedOn, parsed.data);
    return ok(undefined, "Draft saved.");
  } catch (error) {
    return failure(error);
  }
}

export async function discardDraftAction(cvId: string): Promise<ActionResult> {
  const ctx = await requireUser();
  if (!uuid.safeParse(cvId).success) return fail("Not found.");
  await discardDraft(ctx.user.id, cvId);
  return ok(undefined, "Draft discarded.");
}

export async function saveVersionAction(cvId: string, name: string): Promise<ActionResult<{ number: number }>> {
  const ctx = await requireUser();
  if (!uuid.safeParse(cvId).success) return fail("Not found.");
  try {
    const v = await saveDraftAsVersion(ctx.user.id, cvId, String(name ?? "").slice(0, 120));
    await enqueueCvCompile(v.id);
    return ok({ number: v.number }, `Saved as v${v.number}. It is compiling.`);
  } catch (error) {
    return failure(error);
  }
}

export async function compileAction(versionId: string): Promise<ActionResult> {
  const ctx = await requireUser();
  if (!uuid.safeParse(versionId).success || !(await getVersion(ctx.user.id, versionId))) return fail("Not found.");
  const limit = await rateLimit("draft", ctx.user.id, LIMITS.draft);
  if (!limit.ok) return fail(retryMessage(limit));
  await enqueueCvCompile(versionId);
  return ok(undefined, "Compiling…");
}

export async function repairAction(versionId: string): Promise<ActionResult> {
  const ctx = await requireUser();
  if (!uuid.safeParse(versionId).success) return fail("Not found.");
  const v = await getVersion(ctx.user.id, versionId);
  if (!v) return fail("Not found.");
  if (v.compileStatus !== "failed") return fail("Only a version that failed to compile can be repaired.");
  const gate = await aiGate(ctx);
  if (gate) return gate;
  await enqueueCvRepair(ctx.user.id, versionId);
  return ok(undefined, "Repairing: up to 3 attempts, each compiled. This page updates as they finish.");
}

export async function shortenAction(versionId: string): Promise<ActionResult<{ number: number }>> {
  const ctx = await requireUser();
  if (!uuid.safeParse(versionId).success) return fail("Not found.");
  const gate = await aiGate(ctx);
  if (gate) return gate;
  try {
    const v = await shortenToFit(ctx.user.id, versionId);
    await enqueueCvCompile(v.id);
    return ok({ number: v.number }, `Shortened as v${v.number}. It is compiling.`);
  } catch (error) {
    return failure(error);
  }
}

export async function tailorAction(cvId: string, input: unknown): Promise<ActionResult<{ cvId: string; number: number; unsupported: number }>> {
  const ctx = await requireUser();
  if (!uuid.safeParse(cvId).success || !(await getCv(ctx.user.id, cvId))) return fail("Not found.");
  const parsed = tailorSchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  const gate = await aiGate(ctx);
  if (gate) return gate;
  try {
    const d = parsed.data;
    const v = await tailorCv(ctx.user.id, { ...d, cvId, target: parseTarget(d.target), pageTarget: d.pageTarget as 1 | 2 });
    await enqueueCvCompile(v.id);
    const unsupported = ((v.meta.unsupported as unknown[]) ?? []).length;
    await recordAudit({ actor: auditActor(ctx), action: "cv.tailored", targetType: "cv_version", targetId: v.id, ...(await getRequestMeta()) });
    return ok({ cvId: v.cvId, number: v.number, unsupported }, unsupported ? `Created v${v.number}. ${unsupported} detail${unsupported === 1 ? " is" : "s are"} not in your sources: check them.` : `Created v${v.number}. It is compiling.`);
  } catch (error) {
    return failure(error);
  }
}

export async function renameVersionAction(versionId: string, name: string): Promise<ActionResult> {
  const ctx = await requireUser();
  if (!uuid.safeParse(versionId).success) return fail("Not found.");
  try {
    await renameVersion(ctx.user.id, versionId, String(name ?? ""));
    return ok(undefined, "Renamed.");
  } catch (error) {
    return failure(error);
  }
}

export async function renameCvAction(cvId: string, name: string): Promise<ActionResult> {
  const ctx = await requireUser();
  if (!uuid.safeParse(cvId).success) return fail("Not found.");
  await renameCv(ctx.user.id, cvId, String(name ?? ""));
  return ok(undefined, "Renamed.");
}

export async function duplicateVersionAction(versionId: string): Promise<ActionResult<{ number: number }>> {
  const ctx = await requireUser();
  if (!uuid.safeParse(versionId).success) return fail("Not found.");
  try {
    const v = await duplicateVersion(ctx.user.id, versionId);
    await enqueueCvCompile(v.id);
    return ok({ number: v.number }, `Duplicated as v${v.number}.`);
  } catch (error) {
    return failure(error);
  }
}

export async function deleteVersionAction(versionId: string, confirmSent = false): Promise<ActionResult<{ sent: number }>> {
  const ctx = await requireUser();
  if (!uuid.safeParse(versionId).success) return fail("Not found.");
  const sent = await sentEmailsUsing(ctx.user.id, versionId);
  if (sent && !confirmSent) return ok({ sent }, `This version is linked to ${sent} sent email${sent === 1 ? "" : "s"}. Delete anyway?`);
  try {
    await deleteVersion(ctx.user.id, versionId);
    return ok({ sent: 0 }, "Version deleted.");
  } catch (error) {
    return failure(error);
  }
}

export async function deleteCvAction(cvId: string): Promise<ActionResult> {
  const ctx = await requireUser();
  if (!uuid.safeParse(cvId).success) return fail("Not found.");
  await deleteCv(ctx.user.id, cvId);
  return ok(undefined, "CV deleted.");
}

export async function setDefaultFromVersionAction(versionId: string): Promise<ActionResult<{ documentId: string }>> {
  const ctx = await requireUser();
  if (!uuid.safeParse(versionId).success) return fail("Not found.");
  try {
    const id = await setVersionAsDefaultCv(ctx.user.id, versionId);
    return ok({ documentId: id }, "Saved to Documents as your default CV.");
  } catch (error) {
    return failure(error);
  }
}

// --- Statements -----------------------------------------------------------------------------------

export async function createStatementAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  const ctx = await requireUser();
  const parsed = statementCreateSchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  try {
    const s = await createStatement(ctx.user.id, { ...parsed.data, target: parseTarget(parsed.data.target), wordLimit: parsed.data.wordLimit ?? null });
    return ok({ id: s.id }, "Created.");
  } catch (error) {
    return failure(error);
  }
}

export async function updateStatementAction(id: string, input: unknown): Promise<ActionResult> {
  const ctx = await requireUser();
  if (!uuid.safeParse(id).success) return fail("Not found.");
  const parsed = z
    .object({ title: z.string().trim().min(2).max(200).optional(), wordLimit: z.number().int().min(50).max(5000).nullable().optional(), prompts: z.string().max(4000).optional(), outline: z.string().max(8000).optional() })
    .safeParse(input);
  if (!parsed.success) return fail("Check the fields.");
  try {
    await updateStatementMeta(ctx.user.id, id, parsed.data);
    return ok(undefined, "Saved.");
  } catch (error) {
    return failure(error);
  }
}

const factsSchema = z.object({ projectIds: z.array(z.string().uuid()).max(12).default([]), useCv: z.boolean().default(true), notes: z.string().max(2000).default("") });

export async function outlineAction(id: string, input: unknown): Promise<ActionResult<{ outline: string }>> {
  const ctx = await requireUser();
  if (!uuid.safeParse(id).success) return fail("Not found.");
  const gate = await aiGate(ctx);
  if (gate) return gate;
  const parsed = factsSchema.safeParse(input ?? {});
  if (!parsed.success) return fail("Check the fields.");
  try {
    return ok({ outline: await generateOutline(ctx.user.id, id, parsed.data) }, "Outline ready. Edit it, then write the text.");
  } catch (error) {
    return failure(error);
  }
}

export async function writeStatementAction(id: string, input: unknown): Promise<ActionResult<{ number: number; words: number; unsupported: string[] }>> {
  const ctx = await requireUser();
  if (!uuid.safeParse(id).success) return fail("Not found.");
  const gate = await aiGate(ctx);
  if (gate) return gate;
  const parsed = factsSchema.safeParse(input ?? {});
  if (!parsed.success) return fail("Check the fields.");
  try {
    const r = await generateStatementText(ctx.user.id, id, parsed.data);
    return ok({ number: r.version.number, words: r.words, unsupported: r.unsupported.map((c) => c.text) }, `Version ${r.version.number}: ${r.words} words.`);
  } catch (error) {
    return failure(error);
  }
}

export async function saveStatementTextAction(id: string, markdown: string): Promise<ActionResult<{ number: number }>> {
  const ctx = await requireUser();
  if (!uuid.safeParse(id).success || typeof markdown !== "string") return fail("Not found.");
  try {
    const v = await saveEditedVersion(ctx.user.id, id, markdown);
    return ok({ number: v.number }, `Saved as version ${v.number}.`);
  } catch (error) {
    return failure(error);
  }
}

export async function deleteStatementAction(id: string): Promise<ActionResult> {
  const ctx = await requireUser();
  if (!uuid.safeParse(id).success) return fail("Not found.");
  await deleteStatement(ctx.user.id, id);
  return ok(undefined, "Deleted.");
}

export async function bulkDeleteVersionsAction(ids: string[]): Promise<ActionResult<{ deleted: number }>> {
  const ctx = await requireUser();
  const list = z.array(z.string().uuid()).max(100).safeParse(ids);
  if (!list.success) return fail("Not found.");
  let deleted = 0;
  for (const id of list.data) {
    const v = await getVersion(ctx.user.id, id);
    if (!v) continue;
    await deleteVersion(ctx.user.id, id);
    deleted++;
  }
  return ok({ deleted }, `Deleted ${deleted} version${deleted === 1 ? "" : "s"}.`);
}
