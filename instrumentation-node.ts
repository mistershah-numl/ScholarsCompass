import { EnvValidationError, getEnv } from "@/lib/env";

/** Node-only boot checks (§8.11): refuse to start with missing or weak secrets. */
export function verifyEnvironmentOrExit(): void {
  try {
    getEnv();
  } catch (error) {
    if (error instanceof EnvValidationError) {
      console.error(`\n[scholar-compass] Refusing to start.\n${error.message}\nSee .env.example and README.md.\n`);
      process.exit(1);
    }
    throw error;
  }
}
