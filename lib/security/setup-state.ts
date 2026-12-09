/**
 * Setup-completion check used by proxy.ts.
 *
 * The proxy runs as a separate function on serverless hosts (Vercel), where the
 * full database layer (drizzle, ws, pino, audit) is not available to it. So this
 * module reads the one column it needs with the lightest driver available:
 * Neon's HTTP driver (plain fetch), or `pg` for self-hosted Postgres, loaded
 * only when that driver is selected.
 */

const QUERY = "select setup_completed_at from app_settings where id = 1";

let pgPool: { query: (q: string) => Promise<{ rows: Array<{ setup_completed_at: unknown }> }> } | null = null;

export async function readSetupCompleted(env: NodeJS.ProcessEnv = process.env): Promise<boolean> {
  const url = env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  if (env.DB_DRIVER === "node-postgres") {
    if (!pgPool) {
      const pg = (await import("pg")).default;
      pgPool = new pg.Pool({ connectionString: url, max: 1 });
    }
    const { rows } = await pgPool.query(QUERY);
    return Boolean(rows[0]?.setup_completed_at);
  }
  const { neon } = await import("@neondatabase/serverless");
  const rows = (await neon(url).query(QUERY)) as Array<{ setup_completed_at: unknown }>;
  return Boolean(rows[0]?.setup_completed_at);
}
