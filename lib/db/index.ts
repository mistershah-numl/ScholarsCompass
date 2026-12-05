import { Pool as NeonPool, neonConfig } from "@neondatabase/serverless";
import { drizzle as drizzleNeon } from "drizzle-orm/neon-serverless";
import { drizzle as drizzleNodePg, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import ws from "ws";
import { getEnv } from "@/lib/env";
import * as schema from "@/lib/db/schema";
import { withStrictSsl } from "@/lib/db/url";

/**
 * The ONLY place in the codebase that opens a database connection (§1A).
 *
 * - DB_DRIVER=neon (default): @neondatabase/serverless WebSocket Pool, which
 *   supports interactive transactions (needed for credits/payments).
 * - DB_DRIVER=node-postgres: plain `pg` Pool for self-hosted Postgres.
 *
 * Both drivers expose the same Drizzle PgDatabase query API. The neon instance
 * is typed as NodePgDatabase so callers have one type to work with.
 */
export type Database = NodePgDatabase<typeof schema>;

type DbHandle = { db: Database; close: () => Promise<void> };

const globalForDb = globalThis as unknown as { __scholarCompassDb?: DbHandle };

function createDb(): DbHandle {
  const env = getEnv();
  if (env.DB_DRIVER === "node-postgres") {
    const pool = new pg.Pool({ connectionString: withStrictSsl(env.DATABASE_URL), max: 10 });
    return { db: drizzleNodePg(pool, { schema }), close: () => pool.end() };
  }
  neonConfig.webSocketConstructor = ws;
  const pool = new NeonPool({ connectionString: env.DATABASE_URL });
  const db = drizzleNeon(pool, { schema }) as unknown as Database;
  return { db, close: () => pool.end() };
}

function handle(): DbHandle {
  // Reuse across hot reloads in development so we don't leak pools.
  globalForDb.__scholarCompassDb ??= createDb();
  return globalForDb.__scholarCompassDb;
}

/** Lazily-initialised shared Drizzle instance. */
export const db: Database = new Proxy({} as Database, {
  get(_target, prop) {
    const real = handle().db as unknown as Record<PropertyKey, unknown>;
    const value = Reflect.get(real, prop);
    return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(real) : value;
  },
});

export async function closeDb(): Promise<void> {
  const current = globalForDb.__scholarCompassDb;
  globalForDb.__scholarCompassDb = undefined;
  await current?.close();
}
