import { requireUser } from "@/lib/auth/guards";
import { DocumentError, documentFileUrl, getDocument, replaceDocumentFile } from "@/lib/documents";
import { enqueueDocument } from "@/lib/jobs/dispatch";
import { logger } from "@/lib/logger";
import { LIMITS, rateLimit, retryMessage } from "@/lib/rate-limit";

const UUID = /^[0-9a-f-]{36}$/i;

/** View or download a version through a signed link valid for at most 5 minutes (SPEC §J.3). */
export async function GET(request: Request, ctx: RouteContext<"/api/documents/[id]/file">) {
  const auth = await requireUser();
  const { id } = await ctx.params;
  if (!UUID.test(id)) return new Response("Not found", { status: 404 });
  const url = new URL(request.url);
  const v = Number(url.searchParams.get("v"));
  try {
    const signed = await documentFileUrl(auth.user.id, id, Number.isInteger(v) && v > 0 ? v : undefined, url.searchParams.get("download") === "1");
    return new Response(null, { status: 302, headers: { location: signed, "cache-control": "no-store", "referrer-policy": "no-referrer" } });
  } catch (error) {
    if (error instanceof DocumentError) return new Response(error.message, { status: 404 });
    throw error;
  }
}

/** Replace the file with a new version; the old one is kept. */
export async function POST(request: Request, ctx: RouteContext<"/api/documents/[id]/file">) {
  const auth = await requireUser();
  const { id } = await ctx.params;
  if (!UUID.test(id) || !(await getDocument(auth.user.id, id))) return Response.json({ error: "Not found." }, { status: 404 });
  const limit = await rateLimit("upload", auth.user.id, LIMITS.upload);
  if (!limit.ok) return Response.json({ error: retryMessage(limit) }, { status: 429 });
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return Response.json({ error: "Choose a file." }, { status: 400 });
  try {
    const doc = await replaceDocumentFile(auth.user.id, id, file.name, new Uint8Array(await file.arrayBuffer()));
    if (!doc.skipExtraction) await enqueueDocument(doc.id);
    return Response.json({ id: doc.id, version: doc.fileVersion });
  } catch (error) {
    if (error instanceof DocumentError) return Response.json({ error: error.message }, { status: 400 });
    logger.error({ err: error }, "document replace failed");
    return Response.json({ error: "The upload failed. Try again." }, { status: 500 });
  }
}
