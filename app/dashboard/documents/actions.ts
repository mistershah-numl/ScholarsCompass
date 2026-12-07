"use server";

import { z } from "zod";
import { featureAllowed, featureOffMessage } from "@/lib/access/features";
import { recordAudit } from "@/lib/audit";
import { auditActor, requireUser } from "@/lib/auth/guards";
import { DocumentError, deleteDocument, editDocumentText, getDocument, restoreTextVersion, setDefaultCv, updateDocumentMeta } from "@/lib/documents";
import { documentMetaSchema, documentTextSchema } from "@/lib/documents/schemas";
import { fail, ok, zodFieldErrors, type ActionResult } from "@/lib/forms/result";
import { enqueueDocument } from "@/lib/jobs/dispatch";
import { LIMITS, rateLimit, retryMessage } from "@/lib/rate-limit";
import { getRequestMeta } from "@/lib/request";

const uuid = z.string().uuid();

function failure(error: unknown): ActionResult<never> {
  if (error instanceof DocumentError) return fail(error.message);
  throw error;
}

export async function updateDocumentAction(id: string, input: unknown): Promise<ActionResult> {
  const ctx = await requireUser();
  if (!uuid.safeParse(id).success) return fail("Not found.");
  const parsed = documentMetaSchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  try {
    await updateDocumentMeta(ctx.user.id, id, parsed.data);
    return ok(undefined, "Saved.");
  } catch (error) {
    return failure(error);
  }
}

export async function saveDocumentTextAction(id: string, input: unknown): Promise<ActionResult> {
  const ctx = await requireUser();
  if (!uuid.safeParse(id).success) return fail("Not found.");
  const parsed = documentTextSchema.safeParse(input);
  if (!parsed.success) return fail("The text is too long.");
  try {
    await editDocumentText(ctx.user.id, id, parsed.data.text);
    return ok(undefined, "Saved as a new text version.");
  } catch (error) {
    return failure(error);
  }
}

export async function restoreTextAction(id: string, version: number): Promise<ActionResult> {
  const ctx = await requireUser();
  if (!uuid.safeParse(id).success || !Number.isInteger(version)) return fail("Not found.");
  try {
    await restoreTextVersion(ctx.user.id, id, version);
    return ok(undefined, `Version ${version} restored as the current text.`);
  } catch (error) {
    return failure(error);
  }
}

export async function retryDocumentAction(id: string, forceOcr: boolean): Promise<ActionResult> {
  const ctx = await requireUser();
  if (!uuid.safeParse(id).success) return fail("Not found.");
  const doc = await getDocument(ctx.user.id, id);
  if (!doc) return fail("Not found.");
  if (forceOcr) {
    if (!featureAllowed(ctx.settings.featureFlags, "ocr", ctx.isAdmin)) return fail(featureOffMessage(ctx.settings.featureFlags, "ocr"));
    const limit = await rateLimit("forceOcr", ctx.user.id, LIMITS.forceOcr);
    if (!limit.ok) return fail(retryMessage(limit));
  }
  if (["extracting", "ocr"].includes(doc.status)) return fail("This document is being processed.");
  await enqueueDocument(id, { forceOcr });
  return ok(undefined, forceOcr ? "OCR started. The current text is kept as a version." : "Processing again.");
}

export async function setDefaultCvAction(id: string | null): Promise<ActionResult> {
  const ctx = await requireUser();
  if (id !== null && !uuid.safeParse(id).success) return fail("Not found.");
  try {
    await setDefaultCv(ctx.user.id, id);
    return ok(undefined, id ? "Set as your default CV." : "No default CV.");
  } catch (error) {
    return failure(error);
  }
}

export async function deleteDocumentAction(id: string): Promise<ActionResult> {
  const ctx = await requireUser();
  if (!uuid.safeParse(id).success) return fail("Not found.");
  try {
    await deleteDocument(ctx.user.id, id);
    await recordAudit({ actor: auditActor(ctx), action: "document.deleted", targetType: "document", targetId: id, ...(await getRequestMeta()) });
    return ok(undefined, "Deleted.");
  } catch (error) {
    return failure(error);
  }
}
