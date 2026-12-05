import { getEnv } from "@/lib/env";
import type { ServiceHealth } from "@/lib/storage";

export function isLatexWorkerConfigured(): boolean {
  const env = getEnv();
  return Boolean(env.LATEX_WORKER_URL && env.LATEX_WORKER_SECRET);
}

export async function checkLatexWorker(): Promise<ServiceHealth> {
  const env = getEnv();
  if (!isLatexWorkerConfigured()) {
    return { status: "not_configured", message: "No LaTeX worker is configured (LATEX_WORKER_URL)." };
  }
  const started = Date.now();
  try {
    const res = await fetch(new URL("/health", env.LATEX_WORKER_URL), { signal: AbortSignal.timeout(8000), cache: "no-store" });
    if (!res.ok) return { status: "error", message: `The LaTeX worker answered with HTTP ${res.status}.`, latencyMs: Date.now() - started };
    return { status: "ok", message: "The LaTeX worker is reachable.", latencyMs: Date.now() - started };
  } catch {
    return { status: "error", message: "The LaTeX worker did not respond.", latencyMs: Date.now() - started };
  }
}
