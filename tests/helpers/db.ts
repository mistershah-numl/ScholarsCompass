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
    await tx.execute(sql`truncate users, invites, allowlist_entries, rate_limits, notifications, api_keys, model_configs, ai_usage, ai_logs, opportunities, universities, research_runs, professors, embeddings cascade`);
    await tx.execute(sql`delete from app_settings`);
    await tx.execute(sql`insert into app_settings (id) values (1)`);
  });
}
