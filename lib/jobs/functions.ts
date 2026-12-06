import "server-only";
import { logger } from "@/lib/logger";
import { recheckSavedOpportunities } from "@/lib/opportunities/link-check";
import { reverifySavedProfessors } from "@/lib/professors/recheck";
import { sweepStaleRuns } from "@/lib/research/runs";
import { EVENTS, inngest } from "./client";
import { advanceRun } from "./runs";

const MAX_STEPS = 400;

/** A research run as resumable steps: each unit of work is one memoised step. */
export const researchRun = inngest.createFunction(
  {
    id: "research-run",
    triggers: [{ event: EVENTS.runRequested }],
    retries: 2,
    // One run per user at a time is enforced in the database; this keeps a burst from flooding workers.
    concurrency: { limit: 10 },
  },
  async ({ event, step }) => {
    const runId = String((event.data as { runId?: string }).runId ?? "");
    for (let i = 0; i < MAX_STEPS; i++) {
      const outcome = await step.run(`advance-${i}`, () => advanceRun(runId));
      if (outcome === "done") return { runId, steps: i + 1 };
    }
    logger.warn({ runId }, "research run hit the step limit");
    return { runId, steps: MAX_STEPS };
  },
);

/** BP §6A.2: weekly re-verification of saved professors (pages, emails, affiliations). */
export const weeklyProfessorReverify = inngest.createFunction(
  { id: "weekly-professor-reverify", triggers: [{ cron: "TZ=UTC 0 3 * * 1" }], retries: 1 },
  async ({ step }) => {
    let checked = 0;
    for (let i = 0; i < 50; i++) {
      const r = await step.run(`batch-${i}`, () => reverifySavedProfessors({ limit: 25 }));
      checked += r.checked;
      if (!r.more) break;
    }
    return { checked };
  },
);

/** SPEC §F.4: weekly link re-check of saved opportunities. */
export const weeklyOpportunityRecheck = inngest.createFunction(
  { id: "weekly-opportunity-recheck", triggers: [{ cron: "TZ=UTC 0 4 * * 1" }], retries: 1 },
  async ({ step }) => {
    let checked = 0;
    for (let i = 0; i < 50; i++) {
      const r = await step.run(`batch-${i}`, () => recheckSavedOpportunities({ limit: 25 }));
      checked += r.checked;
      if (!r.more) break;
    }
    return { checked };
  },
);

/** Fail runs whose worker died (also done lazily when users open the page). */
export const staleRunSweeper = inngest.createFunction(
  { id: "stale-run-sweeper", triggers: [{ cron: "TZ=UTC */15 * * * *" }] },
  async ({ step }) => {
    await step.run("sweep", () => sweepStaleRuns());
  },
);

export const functions = [researchRun, weeklyProfessorReverify, weeklyOpportunityRecheck, staleRunSweeper];
