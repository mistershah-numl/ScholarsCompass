import { serve } from "inngest/next";
import { inngest } from "@/lib/jobs/client";
import { functions } from "@/lib/jobs/functions";

/**
 * Inngest calls this endpoint to run jobs. Requests are verified with
 * INNGEST_SIGNING_KEY (in dev mode the local dev server is trusted).
 */
export const maxDuration = 300;
export const { GET, POST, PUT } = serve({ client: inngest, functions });
