import { eq, sql } from "drizzle-orm";
import { cache } from "react";
import { db } from "@/lib/db";
import { appSettings } from "@/lib/db/schema";
import { changedFields, recordAudit, type AuditActor } from "@/lib/audit";

export type AppSettings = typeof appSettings.$inferSelect;
export type SettingsPatch = Partial<Omit<AppSettings, "id" | "version" | "updatedAt" | "updatedBy">>;

const SEALED_FIELDS = new Set(["turnstileSecret", "googleClientSecret", "microsoftClientSecret", "email"]);

async function loadSettings(): Promise<AppSettings> {
  const rows = await db.select().from(appSettings).where(eq(appSettings.id, 1)).limit(1);
  if (rows[0]) return rows[0];
  // The migration creates the row; recreate it defensively if someone removed it.
  const inserted = await db.insert(appSettings).values({ id: 1 }).onConflictDoNothing().returning();
  return inserted[0] ?? (await db.select().from(appSettings).where(eq(appSettings.id, 1)))[0];
}

/** Settings for this request. Read fresh per request so access-mode changes apply immediately. */
export const getSettings = cache(loadSettings);

/** Uncached read, for scripts and code paths that just wrote settings. */
export const readSettingsFresh = loadSettings;

/**
 * Update settings, bump the version, and write an audit event with a diff of
 * what changed (sealed secrets appear only as "changed").
 */
export async function updateSettings(
  patch: SettingsPatch,
  actor: AuditActor | null,
  meta: { ip?: string | null; userAgent?: string | null } = {},
  action = "settings.update",
): Promise<AppSettings> {
  return db.transaction(async (tx) => {
    const [before] = await tx.select().from(appSettings).where(eq(appSettings.id, 1)).for("update");
    const [after] = await tx
      .update(appSettings)
      .set({ ...patch, version: sql`${appSettings.version} + 1`, updatedAt: new Date(), updatedBy: actor?.id ?? null })
      .where(eq(appSettings.id, 1))
      .returning();
    const diff = changedFields(before as Record<string, unknown>, patch as Record<string, unknown>);
    for (const key of Object.keys(diff)) {
      if (SEALED_FIELDS.has(key)) diff[key] = { from: before[key as keyof AppSettings] ? "set" : "unset", to: "changed" };
    }
    if (Object.keys(diff).length > 0) {
      await recordAudit({ actor, action, targetType: "settings", targetId: "1", diff, ...meta }, tx);
    }
    return after;
  });
}

export function isSetupComplete(settings: AppSettings): boolean {
  return settings.setupCompletedAt !== null;
}
