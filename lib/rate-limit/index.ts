import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { rateLimits } from "@/lib/db/schema";

/**
 * Fixed-window rate limiter (BP §8.6).
 * Backend: Postgres by default; Upstash Redis when UPSTASH_REDIS_REST_URL and
 * UPSTASH_REDIS_REST_TOKEN are set (better for high traffic).
 */
export type RateLimitResult = { ok: boolean; remaining: number; retryAfterSeconds: number };

export const LIMITS = {
  login: { limit: 10, windowSeconds: 15 * 60 },
  loginIp: { limit: 50, windowSeconds: 15 * 60 },
  signup: { limit: 5, windowSeconds: 60 * 60 },
  passwordReset: { limit: 5, windowSeconds: 60 * 60 },
  mfa: { limit: 10, windowSeconds: 15 * 60 },
  setupToken: { limit: 10, windowSeconds: 15 * 60 },
  emailTest: { limit: 5, windowSeconds: 60 * 60 },
  keyTest: { limit: 30, windowSeconds: 60 * 60 },
  keyReveal: { limit: 10, windowSeconds: 60 * 60 },
  discoveryRun: { limit: 10, windowSeconds: 60 * 60 },
  fetchDetails: { limit: 20, windowSeconds: 60 * 60 },
  /** SPEC §F.4: Re-check now, once per hour per item (per user). */
  recheckItem: { limit: 1, windowSeconds: 60 * 60 },
  recheckUser: { limit: 30, windowSeconds: 60 * 60 },
  report: { limit: 20, windowSeconds: 60 * 60 },
  csvExport: { limit: 30, windowSeconds: 60 * 60 },
  /** Email drafts and rewrites (each is an AI call). */
  draft: { limit: 40, windowSeconds: 60 * 60 },
  addEmail: { limit: 20, windowSeconds: 60 * 60 },
  mailboxSync: { limit: 6, windowSeconds: 60 * 60 },
  chat: { limit: 120, windowSeconds: 60 * 60 },
  upload: { limit: 60, windowSeconds: 60 * 60 },
  forceOcr: { limit: 20, windowSeconds: 60 * 60 },
  /** SPEC §M.3: proof submission is rate-limited. */
  proof: { limit: 10, windowSeconds: 60 * 60 },
  search: { limit: 600, windowSeconds: 60 * 60 },
  import: { limit: 20, windowSeconds: 60 * 60 },
} as const;

async function upstash(key: string, windowSeconds: number): Promise<number> {
  const url = process.env.UPSTASH_REDIS_REST_URL!;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN!;
  const res = await fetch(`${url}/pipeline`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify([
      ["INCR", key],
      ["EXPIRE", key, String(windowSeconds), "NX"],
    ]),
    signal: AbortSignal.timeout(3000),
  });
  if (!res.ok) throw new Error(`Upstash rate limiter returned ${res.status}`);
  const body = (await res.json()) as Array<{ result: number }>;
  return Number(body[0]?.result ?? 0);
}

async function postgres(key: string, windowStart: Date): Promise<number> {
  const rows = await db
    .insert(rateLimits)
    .values({ key, windowStart, count: 1 })
    .onConflictDoUpdate({ target: [rateLimits.key, rateLimits.windowStart], set: { count: sql`${rateLimits.count} + 1` } })
    .returning({ count: rateLimits.count });
  // Opportunistic cleanup of old windows (~1% of calls).
  if (Math.random() < 0.01) {
    await db.delete(rateLimits).where(sql`${rateLimits.windowStart} < now() - interval '1 day'`);
  }
  return rows[0]?.count ?? 1;
}

export async function rateLimit(
  bucket: string,
  identifier: string,
  { limit, windowSeconds }: { limit: number; windowSeconds: number },
  now = Date.now(),
): Promise<RateLimitResult> {
  const windowMs = windowSeconds * 1000;
  const windowStartMs = Math.floor(now / windowMs) * windowMs;
  const key = `rl:${bucket}:${identifier.toLowerCase()}:${windowStartMs}`;
  const useUpstash = Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN);
  const count = useUpstash
    ? await upstash(key, windowSeconds)
    : await postgres(`${bucket}:${identifier.toLowerCase()}`, new Date(windowStartMs));
  const retryAfterSeconds = Math.ceil((windowStartMs + windowMs - now) / 1000);
  return { ok: count <= limit, remaining: Math.max(0, limit - count), retryAfterSeconds };
}

export function retryMessage(result: RateLimitResult): string {
  const minutes = Math.max(1, Math.ceil(result.retryAfterSeconds / 60));
  return `Too many attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
}
