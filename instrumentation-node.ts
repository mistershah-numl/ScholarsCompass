import { EnvValidationError, getEnv } from "@/lib/env";

/** Node-only boot checks (§8.11): refuse to start with missing or weak secrets. */
export function verifyEnvironmentOrExit(): void {
  try {
    getEnv();
  } catch (error) {
    if (error instanceof EnvValidationError) {
      console.error(`\n[scholar-compass] Refusing to start.\n${error.message}\nSee .env.example and README.md.\n`);
      // Serverless functions cannot "refuse to start": exiting only produces an opaque platform error.
      // There, proxy.ts serves a page naming the bad settings instead of the site.
      if (process.env.VERCEL) return;
      process.exit(1);
    }
    throw error;
  }
}
