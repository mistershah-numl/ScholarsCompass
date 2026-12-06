import "server-only";
import { getEnv } from "@/lib/env";

/**
 * Client for the headless-browser fetch worker (workers/fetch). The worker
 * applies the same address rules as safeFetch to every request the page makes,
 * honours robots.txt only through our caller (the reader checks it first), and
 * returns the rendered HTML. Never used to get past logins, paywalls or CAPTCHAs.
 */
export function headlessAvailable(): boolean {
  const env = getEnv();
  return Boolean(env.FETCH_WORKER_URL && env.FETCH_WORKER_SECRET);
}

export async function renderWithWorker(url: string, timeoutMs = 30_000): Promise<{ finalUrl: string; status: number; html: string } | null> {
  const env = getEnv();
  if (!env.FETCH_WORKER_URL || !env.FETCH_WORKER_SECRET) return null;
  const res = await fetch(new URL("/render", env.FETCH_WORKER_URL), {
    method: "POST",
    headers: { "content-type": "application/json", "x-worker-secret": env.FETCH_WORKER_SECRET },
    body: JSON.stringify({ url, timeoutMs: timeoutMs - 5000 }),
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { finalUrl?: string; status?: number; html?: string };
  if (typeof data.html !== "string" || data.html.length > 4 * 1024 * 1024) return null;
  return { finalUrl: data.finalUrl ?? url, status: data.status ?? 200, html: data.html };
}

export async function headlessHealth(): Promise<"ok" | "unconfigured" | "down"> {
  const env = getEnv();
  if (!env.FETCH_WORKER_URL) return "unconfigured";
  try {
    const res = await fetch(new URL("/health", env.FETCH_WORKER_URL), { signal: AbortSignal.timeout(5000), cache: "no-store" });
    return res.ok ? "ok" : "down";
  } catch {
    return "down";
  }
}
