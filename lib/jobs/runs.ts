import "server-only";
import { advanceOpportunityRun } from "@/lib/discovery/opportunities";
import { advanceProfessorRun } from "@/lib/discovery/professors";
import { driveInline, loadRun, type StepOutcome } from "@/lib/research/runs";

/** One unit of work on any research run, chosen by its kind. */
export async function advanceRun(runId: string): Promise<StepOutcome> {
  const run = await loadRun(runId);
  if (!run) return "done";
  return run.kind === "professors" ? advanceProfessorRun(runId) : advanceOpportunityRun(runId);
}

export async function driveRunInline(runId: string): Promise<void> {
  await driveInline(() => advanceRun(runId));
}
