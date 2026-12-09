import "server-only";
import { after } from "next/server";
import { logger } from "@/lib/logger";
import { EVENTS, inngest, jobsEnabled } from "./client";
import { buildExport } from "@/lib/account/export-zip";
import { repairVersion } from "@/lib/cv/ai";
import { compileVersion } from "@/lib/cv";
import { processDocument } from "@/lib/documents/process";
import { driveSyncInline } from "@/lib/mailbox/sync";
import { driveRunInline } from "./runs";

/**
 * Start a research run: as an Inngest job when configured (durable, resumable
 * steps), otherwise in this process after the response is sent. In-process runs
 * write a heartbeat; a run silent for 15 minutes is marked failed by the sweeper.
 */
/**
 * Run after the response when inside a request; outside one (the in-process
 * scheduler, scripts) `after()` is unavailable, so the work just runs detached.
 */
function later(fn: () => unknown): void {
  try {
    after(async () => {
      await fn();
    });
  } catch {
    void Promise.resolve()
      .then(fn)
      .catch((error) => logger.error({ err: error }, "background work failed"));
  }
}

export async function enqueueRun(runId: string): Promise<"job" | "inline"> {
  if (jobsEnabled()) {
    try {
      await inngest.send({ name: EVENTS.runRequested, data: { runId } });
      return "job";
    } catch (error) {
      logger.warn({ err: error, runId }, "inngest send failed; running in-process");
    }
  }
  later(() => driveRunInline(runId));
  return "inline";
}

/** Start a mailbox sync the same way (the connection must already be queued by requestSync). */
export async function enqueueMailboxSync(connectionId: string): Promise<"job" | "inline"> {
  if (jobsEnabled()) {
    try {
      await inngest.send({ name: EVENTS.mailboxSync, data: { connectionId } });
      return "job";
    } catch (error) {
      logger.warn({ err: error, connectionId }, "inngest send failed; syncing in-process");
    }
  }
  later(() => driveSyncInline(connectionId));
  return "inline";
}

/** Process an uploaded document (extraction, OCR) in the background. */
export async function enqueueDocument(documentId: string, options: { forceOcr?: boolean } = {}): Promise<"job" | "inline"> {
  if (jobsEnabled()) {
    try {
      await inngest.send({ name: EVENTS.documentProcess, data: { documentId, forceOcr: Boolean(options.forceOcr) } });
      return "job";
    } catch (error) {
      logger.warn({ err: error, documentId }, "inngest send failed; processing in-process");
    }
  }
  later(() => processDocument(documentId, options));
  return "inline";
}

/** Compile a CV version in the background (SPEC §L.5). */
export async function enqueueCvCompile(versionId: string): Promise<void> {
  if (jobsEnabled()) {
    try {
      await inngest.send({ name: EVENTS.cvCompile, data: { versionId } });
      return;
    } catch (error) {
      logger.warn({ err: error, versionId }, "inngest send failed; compiling in-process");
    }
  }
  later(() => compileVersion(versionId).then(() => undefined));
}

/** AI repair of a failed version (up to 3 compiled attempts). */
export async function enqueueCvRepair(userId: string, versionId: string): Promise<void> {
  if (jobsEnabled()) {
    try {
      await inngest.send({ name: EVENTS.cvRepair, data: { userId, versionId } });
      return;
    } catch (error) {
      logger.warn({ err: error, versionId }, "inngest send failed; repairing in-process");
    }
  }
  later(() => repairVersion(userId, versionId).then(() => undefined));
}

/** Build a data export ZIP in the background (SPEC §O.3). */
export async function enqueueDataExport(exportId: string): Promise<void> {
  if (jobsEnabled()) {
    try {
      await inngest.send({ name: EVENTS.dataExport, data: { exportId } });
      return;
    } catch (error) {
      logger.warn({ err: error, exportId }, "inngest send failed; exporting in-process");
    }
  }
  later(() => buildExport(exportId));
}
