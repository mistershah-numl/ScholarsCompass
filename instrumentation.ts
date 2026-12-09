/** Runs once when a Next.js server instance starts. */
export async function register() {
  // `next build` prerenders without production secrets; validation happens at runtime start.
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NEXT_PHASE !== "phase-production-build") {
    const { verifyEnvironmentOrExit } = await import("./instrumentation-node");
    verifyEnvironmentOrExit();
    // Without Inngest, scheduled work (never on Vercel: serverless functions do not keep timers) (reminders, auto-recommendations, retention, plan expiry) runs in-process.
    if (!process.env.VERCEL && !process.env.INNGEST_EVENT_KEY && !process.env.INNGEST_DEV && process.env.DISABLE_IN_PROCESS_SCHEDULER !== "1") {
      const { startInProcessScheduler } = await import("./lib/automation/schedule");
      startInProcessScheduler();
    }
  }
}
