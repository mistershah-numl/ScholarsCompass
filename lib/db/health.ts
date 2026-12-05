import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

export type DbHealth =
  | { ok: true; latencyMs: number }
  | { ok: false; latencyMs: number; error: string };

/**
 * Pings the database. The timeout is deliberately generous: a Neon compute
 * that scaled to zero takes ~1s to wake, which is normal, not an outage.
 */
export async function checkDatabase(timeoutMs = 10_000): Promise<DbHealth> {
  const started = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      db.execute(sql`select 1`),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("timed out")), timeoutMs);
      }),
    ]);
    return { ok: true, latencyMs: Date.now() - started };
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    // Safe, generic error: never include connection strings or credentials.
    return {
      ok: false,
      latencyMs: Date.now() - started,
      error: message === "timed out" ? "Database did not respond in time" : "Database unreachable",
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
