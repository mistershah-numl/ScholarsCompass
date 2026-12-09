import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import { withStrictSsl } from "../lib/db/url";

/** Fresh database for every E2E run: migrate, then wipe all application rows. */
export default async function globalSetup() {
  const url = process.env.TEST_DATABASE_URL!;
  const pool = new pg.Pool({ connectionString: withStrictSsl(url), max: 1 });
  try {
    await migrate(drizzle(pool), { migrationsFolder: "./drizzle" });
    const client = await pool.connect();
    try {
      await client.query("begin");
      await client.query("set local scholar_compass.audit_purge = 'on'");
      await client.query("delete from audit_events");
      // Every application table (except reference data seeded by migrations), so new tables are wiped too.
      const { rows } = await client.query<{ name: string }>(
        "select quote_ident(tablename) as name from pg_tables where schemaname = 'public' and tablename not in ('audit_events', 'app_settings', 'model_prices')",
      );
      if (rows.length) await client.query(`truncate ${rows.map((r) => r.name).join(", ")} cascade`);
      await client.query("delete from app_settings");
      await client.query("insert into app_settings (id) values (1)");
      await client.query("commit");
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}
