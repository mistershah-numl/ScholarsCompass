import "server-only";
import { refundByRef } from "@/lib/credits";
import { and, eq, inArray, lt, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { researchRuns } from "@/lib/db/schema";
import type { RunKind, RunMode } from "@/lib/opportunities/constants";

/**
 * Research-run lifecycle shared by opportunity and professor discovery (BP §6A).
 * A run is advanced one unit of work at a time (`advance` → "more" | "done"); its
 * working state lives in research_runs.state, so a step that is retried or resumed
 * by the job runner starts from the last saved state.
 */

export const STALE_MS = 15 * 60 * 1000;

export class RunError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RunError";
  }
}

export type Run = typeof researchRuns.$inferSelect;
export type StepOutcome = "more" | "done";

/** Runs that stopped reporting progress (server restart, timeout) are failed so a new run can start. */
export async function sweepStaleRuns(userId?: string): Promise<void> {
  const cutoff = new Date(Date.now() - STALE_MS);
  const failed = await db
    .update(researchRuns)
    .set({ status: "failed", error: "The run stopped unexpectedly. You can start a new one.", finishedAt: new Date(), state: {} })
    .where(
      and(
        inArray(researchRuns.status, ["queued", "running", "cancelling"]),
        or(lt(researchRuns.heartbeatAt, cutoff), and(sql`${researchRuns.heartbeatAt} is null`, lt(researchRuns.createdAt, cutoff))),
        userId ? eq(researchRuns.userId, userId) : undefined,
      ),
    )
    .returning({ id: researchRuns.id, userId: researchRuns.userId });
  for (const r of failed) if (r.userId) await refundByRef(r.userId, `run:${r.id}`);
}

export async function createRun(
  userId: string,
  kind: RunKind,
  input: { mode: RunMode; hint: string; filters: Record<string, unknown>; progress: Record<string, unknown> },
): Promise<string> {
  await sweepStaleRuns(userId);
  try {
    const [row] = await db
      .insert(researchRuns)
      .values({ userId, kind, mode: input.mode, hint: input.hint || null, filters: input.filters, progress: input.progress, heartbeatAt: new Date() })
      .returning({ id: researchRuns.id });
    return row.id;
  } catch (error) {
    const code = (error as { code?: string }).code ?? (error as { cause?: { code?: string } }).cause?.code;
    if (code === "23505") throw new RunError("A discovery run is already in progress. Wait for it to finish or cancel it.");
    throw error;
  }
}

export async function cancelRun(userId: string, runId: string): Promise<boolean> {
  const rows = await db
    .update(researchRuns)
    .set({ status: "cancelling" })
    .where(and(eq(researchRuns.id, runId), eq(researchRuns.userId, userId), inArray(researchRuns.status, ["queued", "running"])))
    .returning({ id: researchRuns.id });
  return rows.length > 0;
}

export async function getRun(userId: string, runId: string): Promise<Run | null> {
  const [row] = await db
    .select()
    .from(researchRuns)
    .where(and(eq(researchRuns.id, runId), eq(researchRuns.userId, userId)))
    .limit(1);
  return row ?? null;
}

export async function loadRun(runId: string): Promise<Run | null> {
  const [row] = await db.select().from(researchRuns).where(eq(researchRuns.id, runId)).limit(1);
  return row ?? null;
}

export async function latestRun(userId: string, kind: RunKind): Promise<Run | null> {
  await sweepStaleRuns(userId);
  const [row] = await db
    .select()
    .from(researchRuns)
    .where(and(eq(researchRuns.userId, userId), eq(researchRuns.kind, kind)))
    .orderBy(sql`${researchRuns.createdAt} desc`)
    .limit(1);
  return row ?? null;
}

export async function listRuns(userId: string, kind: RunKind, limit = 20) {
  return db
    .select({
      id: researchRuns.id,
      mode: researchRuns.mode,
      status: researchRuns.status,
      createdAt: researchRuns.createdAt,
      finishedAt: researchRuns.finishedAt,
      progress: researchRuns.progress,
    })
    .from(researchRuns)
    .where(and(eq(researchRuns.userId, userId), eq(researchRuns.kind, kind)))
    .orderBy(sql`${researchRuns.createdAt} desc`)
    .limit(limit);
}

export async function isCancelling(runId: string): Promise<boolean> {
  const [r] = await db.select({ status: researchRuns.status }).from(researchRuns).where(eq(researchRuns.id, runId));
  return r?.status === "cancelling";
}

export async function saveRun(runId: string, patch: Partial<typeof researchRuns.$inferInsert>): Promise<void> {
  await db
    .update(researchRuns)
    .set({ ...patch, heartbeatAt: new Date() })
    .where(eq(researchRuns.id, runId));
}

/** Drive a run to the end in this process (no job runner, and tests). */
export async function driveInline(advance: () => Promise<StepOutcome>, maxSteps = 500): Promise<void> {
  for (let i = 0; i < maxSteps; i++) if ((await advance()) === "done") return;
}

/** A throttled progress writer used inside one step. */
export function progressWriter(runId: string, snapshot: () => Partial<typeof researchRuns.$inferInsert>) {
  let last = 0;
  return async (force = false) => {
    if (!force && Date.now() - last < 1500) return;
    last = Date.now();
    await saveRun(runId, snapshot());
  };
}

/** Run `fn` over items with bounded concurrency, stopping early when `stop()` says so. */
export async function pool<T>(items: T[], concurrency: number, fn: (item: T) => Promise<void>, stop?: () => Promise<boolean>): Promise<boolean> {
  let index = 0;
  let stopped = false;
  const worker = async () => {
    while (!stopped && index < items.length) {
      const item = items[index++];
      if (stop && (await stop())) {
        stopped = true;
        return;
      }
      await fn(item);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, items.length)) }, worker));
  return stopped;
}

export function errorMessage(error: unknown): string {
  if (error instanceof RunError) return error.message;
  return (error as { userMessage?: string }).userMessage ?? "The run failed. Try again later.";
}
