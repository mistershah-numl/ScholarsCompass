import "server-only";
import { after } from "next/server";
import { logger } from "@/lib/logger";
import { EVENTS, inngest, jobsEnabled } from "./client";
import { driveSyncInline } from "@/lib/mailbox/sync";
import { driveRunInline } from "./runs";

/**
 * Start a research run: as an Inngest job when configured (durable, resumable
 * steps), otherwise in this process after the response is sent. In-process runs
 * write a heartbeat; a run silent for 15 minutes is marked failed by the sweeper.
 */
export async function enqueueRun(runId: string): Promise<"job" | "inline"> {
  if (jobsEnabled()) {
    try {
      await inngest.send({ name: EVENTS.runRequested, data: { runId } });
      return "job";
    } catch (error) {
      logger.warn({ err: error, runId }, "inngest send failed; running in-process");
    }
  }
  after(() => driveRunInline(runId));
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
  after(() => driveSyncInline(connectionId));
  return "inline";
}
