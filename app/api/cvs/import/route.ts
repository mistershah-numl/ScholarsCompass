import { requireUser } from "@/lib/auth/guards";
import { CvError, importLatexCv } from "@/lib/cv";
import { LATEX_ENGINES, type LatexEngine } from "@/lib/cv/constants";
import { enqueueCvCompile } from "@/lib/jobs/dispatch";
import { logger } from "@/lib/logger";
import { LIMITS, rateLimit, retryMessage } from "@/lib/rate-limit";

/** Upload LaTeX: a .tex or a .zip (SPEC §L.2). Compiled once to validate. */
export async function POST(request: Request) {
  const ctx = await requireUser();
  const limit = await rateLimit("upload", ctx.user.id, LIMITS.upload);
  if (!limit.ok) return Response.json({ error: retryMessage(limit) }, { status: 429 });
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!form || !(file instanceof File)) return Response.json({ error: "Choose a .tex or .zip file." }, { status: 400 });
  const engine = String(form.get("engine") ?? "");
  try {
    const r = await importLatexCv(ctx.user.id, {
      filename: file.name,
      bytes: new Uint8Array(await file.arrayBuffer()),
      main: String(form.get("main") ?? "") || null,
      engine: (LATEX_ENGINES as readonly string[]).includes(engine) ? (engine as LatexEngine) : undefined,
      asBase: form.get("asBase") === "1",
      name: String(form.get("name") ?? "").slice(0, 120) || undefined,
    });
    if ("needsMain" in r) return Response.json({ needsMain: r.needsMain }, { status: 409 });
    await enqueueCvCompile(r.id);
    return Response.json({ cvId: r.cvId, number: r.number });
  } catch (error) {
    if (error instanceof CvError) return Response.json({ error: error.message }, { status: 400 });
    logger.error({ err: error }, "latex import failed");
    return Response.json({ error: "The upload failed. Try again." }, { status: 500 });
  }
}
