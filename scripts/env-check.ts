/** pnpm env:check — validate .env without starting the app. Prints no secret values. */
import "dotenv/config";
import { EnvValidationError, parseEnv } from "@/lib/env";

try {
  const env = parseEnv(process.env);
  console.log(`Environment OK (DB_DRIVER=${env.DB_DRIVER}, NODE_ENV=${env.NODE_ENV}).`);
} catch (error) {
  if (error instanceof EnvValidationError) {
    console.error(error.message);
    process.exit(1);
  }
  throw error;
}
