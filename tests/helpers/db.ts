import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

export const hasTestDb = Boolean(process.env.TEST_DATABASE_URL);

/**
 * Wipe every application table in the TEST database. Refuses to run unless the
 * app is connected to TEST_DATABASE_URL.
 */
export async function resetDatabase(): Promise<void> {
  if (!process.env.TEST_DATABASE_URL || process.env.DATABASE_URL !== process.env.TEST_DATABASE_URL) {
    throw new Error("resetDatabase() only runs against TEST_DATABASE_URL.");
  }
  await db.transaction(async (tx) => {
    // audit_events is append-only; the retention flag allows DELETE in this transaction only.
    await tx.execute(sql`set local scholar_compass.audit_purge = 'on'`);
    await tx.execute(sql`delete from audit_events`);
    // Every application table (except reference data seeded by migrations), so new tables are wiped too.
    const tables = await tx.execute<{ name: string }>(
      sql`select quote_ident(tablename) as name from pg_tables where schemaname = 'public' and tablename not in ('audit_events', 'app_settings', 'model_prices')`,
    );
    const names = tables.rows.map((r) => r.name);
    if (names.length) await tx.execute(sql.raw(`truncate ${names.join(", ")} cascade`));
    await tx.execute(sql`delete from app_settings`);
    await tx.execute(sql`insert into app_settings (id) values (1)`);
  });
}
