/** Runs once when a Next.js server instance starts. */
export async function register() {
  // `next build` prerenders without production secrets; validation happens at runtime start.
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NEXT_PHASE !== "phase-production-build") {
    const { verifyEnvironmentOrExit } = await import("./instrumentation-node");
    verifyEnvironmentOrExit();
  }
}
