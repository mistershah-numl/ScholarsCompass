import { timingSafeEqual } from "node:crypto";
import { connection } from "next/server";
import { getEnv } from "@/lib/env";
import { runDaily, runHourly, runInProcessExtras, runSweeps } from "@/lib/automation/schedule";

/**
 * Scheduled work for serverless hosts without Inngest (Vercel Cron, or any scheduler
 * that can send `Authorization: Bearer <CRON_SECRET>`). Every task is idempotent and
 * locked, so calling this more often (e.g. hourly from cron-job.org) only makes reminders and
 * recommendations more timely.
 */
export const maxDuration = 300;

function authorized(request: Request, secret: string | undefined): boolean {
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function GET(request: Request) {
  await connection();
  const env = getEnv();
  if (!authorized(request, env.CRON_SECRET)) return new Response("Not found", { status: 404 });
  const now = new Date();
  const started = Date.now();
  await runSweeps();
  await runHourly(now);
  // Daily work once a day, in the 03:00 UTC hour (Vercel's daily cron fires inside it; hourly pings skip it).
  const daily = now.getUTCHours() === 3;
  if (daily) {
    await runDaily(now);
    await runInProcessExtras(now);
  }
  return Response.json({ ok: true, daily, durationMs: Date.now() - started });
}
