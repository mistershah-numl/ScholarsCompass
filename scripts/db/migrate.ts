/**
 * pnpm db:migrate
 *
 * Applies versioned Drizzle migrations from ./drizzle using the DIRECT
 * connection string (DIRECT_DATABASE_URL), falling back to DATABASE_URL for
 * self-hosted Postgres where there is no pooler.
 */
import "dotenv/config";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import { withStrictSsl } from "../../lib/db/url";

async function main() {
  const url = process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!url) {
    console.error("DIRECT_DATABASE_URL (or DATABASE_URL_UNPOOLED / DATABASE_URL) must be set to run migrations.");
    process.exit(1);
  }
  const pool = new pg.Pool({ connectionString: withStrictSsl(url), max: 1 });
  try {
    const started = Date.now();
    await migrate(drizzle(pool), { migrationsFolder: "./drizzle" });
    console.log(`Migrations applied in ${Date.now() - started} ms.`);
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  // Strip any credentials that might appear in driver errors.
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause : undefined;
  const code = cause && "code" in cause ? ` [${String((cause as { code?: unknown }).code)}]` : "";
  const scrub = (s: string) => s.replace(/\/\/[^@\s]+@/g, "//[REDACTED]@");
  console.error("Migration failed:", scrub(message));
  if (cause) console.error(`Cause${code}:`, scrub(cause.message));
  process.exit(1);
});
