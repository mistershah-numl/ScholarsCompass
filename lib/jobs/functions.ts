import "server-only";
import { logger } from "@/lib/logger";
import { repairVersion } from "@/lib/cv/ai";
import { compileVersion } from "@/lib/cv";
import { processDocument, sweepStaleDocuments } from "@/lib/documents/process";
import { buildExport } from "@/lib/account/export-zip";
import { runDaily, runHourly } from "@/lib/automation/schedule";
import { advanceMailboxSync, connectionsDueForSync, requestSync, sweepStaleSyncs } from "@/lib/mailbox/sync";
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
    await step.run("sweep-documents", () => sweepStaleDocuments());
  },
);

/** BP §6A.3: one mailbox sync as resumable steps. */
export const mailboxSync = inngest.createFunction(
  { id: "mailbox-sync", triggers: [{ event: EVENTS.mailboxSync }], retries: 2, concurrency: { limit: 5 } },
  async ({ event, step }) => {
    const connectionId = String((event.data as { connectionId?: string }).connectionId ?? "");
    for (let i = 0; i < MAX_STEPS; i++) {
      const outcome = await step.run(`advance-${i}`, () => advanceMailboxSync(connectionId));
      if (outcome === "done") return { connectionId, steps: i + 1 };
    }
    return { connectionId, steps: MAX_STEPS };
  },
);

/** Daily sync of every connected mailbox (new replies, bounces, aging recommendations). */
export const dailyMailboxSync = inngest.createFunction(
  { id: "daily-mailbox-sync", triggers: [{ cron: "TZ=UTC 0 5 * * *" }], retries: 1 },
  async ({ step }) => {
    const due = await step.run("list", async () => {
      await sweepStaleSyncs();
      return connectionsDueForSync();
    });
    let queued = 0;
    for (const c of due) {
      const ok = await step.run(`queue-${c.id}`, () => requestSync(c.userId, c.id));
      if (!ok) continue;
      await step.sendEvent(`send-${c.id}`, { name: EVENTS.mailboxSync, data: { connectionId: c.id } });
      queued++;
    }
    return { queued };
  },
);

/** SPEC §J.2: one document's extraction and OCR. */
export const documentProcess = inngest.createFunction(
  { id: "document-process", triggers: [{ event: EVENTS.documentProcess }], retries: 1, concurrency: { limit: 5 } },
  async ({ event, step }) => {
    const data = event.data as { documentId?: string; forceOcr?: boolean };
    await step.run("process", () => processDocument(String(data.documentId ?? ""), { forceOcr: Boolean(data.forceOcr) }));
  },
);

/** SPEC §L.5: compile one CV version in the sandboxed worker. */
export const cvCompile = inngest.createFunction(
  { id: "cv-compile", triggers: [{ event: EVENTS.cvCompile }], retries: 1, concurrency: { limit: 4 } },
  async ({ event, step }) => {
    await step.run("compile", async () => {
      await compileVersion(String((event.data as { versionId?: string }).versionId ?? ""));
    });
  },
);

/** SPEC §L.5: AI repair, up to 3 compiled attempts. One step: attempts depend on each other. */
export const cvRepair = inngest.createFunction(
  { id: "cv-repair", triggers: [{ event: EVENTS.cvRepair }], retries: 0, concurrency: { limit: 2 } },
  async ({ event, step }) => {
    const data = event.data as { userId?: string; versionId?: string };
    await step.run("repair", async () => {
      await repairVersion(String(data.userId ?? ""), String(data.versionId ?? ""));
    });
  },
);

/** SPEC §N.2, §N.4: reminders at 08:00 local time and auto-recommendation slots, hourly. */
export const hourlyAutomation = inngest.createFunction({ id: "hourly-automation", triggers: [{ cron: "TZ=UTC 5 * * * *" }], retries: 1 }, async ({ step }) => step.run("hourly", () => runHourly()));

/** Retention, alerts and plan expiry (SPEC §M.2, §N.3; BP §5.4, §5.8), daily. */
export const dailyMaintenance = inngest.createFunction({ id: "daily-maintenance", triggers: [{ cron: "TZ=UTC 30 3 * * *" }], retries: 1 }, async ({ step }) => step.run("daily", () => runDaily()));

/** SPEC §O.3: build a data export ZIP. */
export const dataExport = inngest.createFunction({ id: "data-export", triggers: [{ event: EVENTS.dataExport }], retries: 1, concurrency: { limit: 2 } }, async ({ event, step }) => {
  await step.run("build", () => buildExport(String((event.data as { exportId?: string }).exportId ?? "")));
});

export const functions = [hourlyAutomation, dailyMaintenance, dataExport, cvCompile, cvRepair, documentProcess, researchRun, weeklyProfessorReverify, weeklyOpportunityRecheck, staleRunSweeper, mailboxSync, dailyMailboxSync];
