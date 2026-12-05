import { connection } from "next/server";
import { checkDatabase } from "@/lib/db/health";

/**
 * Public liveness/readiness probe. Returns only coarse status, never details
 * that would help an attacker (versions, hosts, error internals).
 */
export async function GET() {
  await connection();
  const database = await checkDatabase();
  const ok = database.ok;
  return Response.json(
    {
      status: ok ? "ok" : "degraded",
      checks: {
        database: database.ok
          ? { ok: true, latencyMs: database.latencyMs }
          : { ok: false, error: database.error },
      },
      time: new Date().toISOString(),
    },
    { status: ok ? 200 : 503, headers: { "cache-control": "no-store" } },
  );
}
