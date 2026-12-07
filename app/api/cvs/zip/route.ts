import { zipSync } from "fflate";
import { requireUser } from "@/lib/auth/guards";
import { versionPdf } from "@/lib/cv";
import { LIMITS, rateLimit } from "@/lib/rate-limit";

/** Bulk download: a ZIP of the selected versions' PDFs (SPEC §L.7). */
export async function POST(request: Request) {
  const ctx = await requireUser();
  const limit = await rateLimit("csv-export", ctx.user.id, LIMITS.csvExport);
  if (!limit.ok) return new Response("Too many downloads. Try again later.", { status: 429 });
  const form = await request.formData().catch(() => null);
  const ids = (form?.getAll("v") ?? []).map(String).filter((v) => /^[0-9a-f-]{36}$/i.test(v)).slice(0, 50);
  if (!ids.length) return new Response("Select at least one CV version.", { status: 400 });
  const files: Record<string, Uint8Array> = {};
  for (const id of ids) {
    const pdf = await versionPdf(ctx.user.id, id);
    if (pdf) files[pdf.name in files ? `${id.slice(0, 8)}-${pdf.name}` : pdf.name] = pdf.bytes;
  }
  if (!Object.keys(files).length) return new Response("None of the selected versions has a PDF yet.", { status: 404 });
  return new Response(new Uint8Array(zipSync(files, { level: 0 })), {
    headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="cvs-${new Date().toISOString().slice(0, 10)}.zip"`, "cache-control": "no-store" },
  });
}
