import { recordAudit } from "@/lib/audit";
import { auditActor, requireUser } from "@/lib/auth/guards";
import { DOC_CATEGORIES, type DocCategory } from "@/lib/documents/constants";
import { DocumentError, uploadDocument } from "@/lib/documents";
import { enqueueDocument } from "@/lib/jobs/dispatch";
import { logger } from "@/lib/logger";
import { LIMITS, rateLimit, retryMessage } from "@/lib/rate-limit";
import { getRequestMeta } from "@/lib/request";

/** Upload one document (multipart). One file per request so the browser can show per-file progress (SPEC §J.1). */
export async function POST(request: Request) {
  const ctx = await requireUser();
  const limit = await rateLimit("upload", ctx.user.id, LIMITS.upload);
  if (!limit.ok) return Response.json({ error: retryMessage(limit) }, { status: 429 });
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  const category = String(form?.get("category") ?? "");
  if (!form || !(file instanceof File)) return Response.json({ error: "Choose a file." }, { status: 400 });
  if (!DOC_CATEGORIES.includes(category as DocCategory)) return Response.json({ error: "Pick a category." }, { status: 400 });
  try {
    const doc = await uploadDocument(ctx.user.id, {
      filename: file.name,
      bytes: new Uint8Array(await file.arrayBuffer()),
      category: category as DocCategory,
      customLabel: String(form.get("customLabel") ?? "").slice(0, 60) || null,
      skipExtraction: form.get("skipExtraction") === "1",
    });
    await recordAudit({ actor: auditActor(ctx), action: "document.uploaded", targetType: "document", targetId: doc.id, diff: { kind: doc.kind, size: doc.sizeBytes }, ...(await getRequestMeta()) });
    if (!doc.skipExtraction) await enqueueDocument(doc.id);
    return Response.json({ id: doc.id, name: doc.name });
  } catch (error) {
    if (error instanceof DocumentError) return Response.json({ error: error.message }, { status: 400 });
    logger.error({ err: error }, "document upload failed");
    return Response.json({ error: "The upload failed. Try again." }, { status: 500 });
  }
}
