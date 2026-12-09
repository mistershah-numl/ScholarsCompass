import "server-only";
import { Inngest } from "inngest";
import { getEnv } from "@/lib/env";

/**
 * Background jobs (BP §1: Inngest). The SDK reads INNGEST_EVENT_KEY,
 * INNGEST_SIGNING_KEY, INNGEST_DEV and INNGEST_BASE_URL from the environment.
 * When none is set, jobs run in-process after the request instead (see dispatch).
 */
export const inngest = new Inngest({ id: "scholar-compass" });

export function jobsEnabled(): boolean {
  const env = getEnv();
  return Boolean(env.INNGEST_EVENT_KEY || env.INNGEST_DEV);
}

export const EVENTS = {
  runRequested: "research/run.requested",
  mailboxSync: "mailbox/sync.requested",
  documentProcess: "documents/process.requested",
  cvCompile: "cv/compile.requested",
  cvRepair: "cv/repair.requested",
  dataExport: "account/export.requested",
} as const;
