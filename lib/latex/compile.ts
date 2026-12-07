import "server-only";
import { getEnv } from "@/lib/env";
import type { LatexEngine } from "@/lib/cv/constants";
import { isLatexWorkerConfigured } from "./health";

/** Client for the sandboxed LaTeX worker (workers/latex). */

export type CompileInput = { main: string; engine: LatexEngine; files: Record<string, { text: string } | { base64: string }> };
export type CompileOutput = { ok: true; pdf: Uint8Array; log: string; durationMs: number } | { ok: false; error: string; errors: string[]; log: string; durationMs: number | null; unavailable?: boolean };

export async function compileLatex(input: CompileInput, fetchImpl: typeof fetch = fetch): Promise<CompileOutput> {
  if (!isLatexWorkerConfigured()) return { ok: false, error: "The LaTeX worker is not set up on this site.", errors: [], log: "", durationMs: null, unavailable: true };
  const env = getEnv();
  for (let attempt = 0; attempt < 3; attempt++) {
    let res: Response;
    try {
      res = await fetchImpl(new URL("/compile", env.LATEX_WORKER_URL), {
        method: "POST",
        headers: { "content-type": "application/json", "x-worker-secret": env.LATEX_WORKER_SECRET! },
        body: JSON.stringify(input),
        signal: AbortSignal.timeout(120_000),
        cache: "no-store",
      });
    } catch {
      return { ok: false, error: "The LaTeX worker did not respond.", errors: [], log: "", durationMs: null, unavailable: true };
    }
    if (res.status === 429 && attempt < 2) {
      await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
      continue;
    }
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; pdfBase64?: string; error?: string; errors?: string[]; log?: string; durationMs?: number };
    if (res.ok && body.ok && body.pdfBase64) return { ok: true, pdf: new Uint8Array(Buffer.from(body.pdfBase64, "base64")), log: body.log ?? "", durationMs: body.durationMs ?? 0 };
    if (res.status === 401) return { ok: false, error: "The LaTeX worker refused the app's secret.", errors: [], log: "", durationMs: null, unavailable: true };
    return { ok: false, error: body.error ?? `Compilation failed (HTTP ${res.status}).`, errors: body.errors ?? [], log: body.log ?? "", durationMs: body.durationMs ?? null };
  }
  return { ok: false, error: "The LaTeX worker is busy. Try again in a minute.", errors: [], log: "", durationMs: null, unavailable: true };
}
