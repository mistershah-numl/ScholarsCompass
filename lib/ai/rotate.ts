import { eq, ne } from "drizzle-orm";
import { db } from "@/lib/db";
import { apiKeys, appSettings, userTotp, type EmailSettings, type SealedValue } from "@/lib/db/schema";
import { currentKeyVersion, open, resealIfStale, seal } from "@/lib/crypto/secretbox";
import { GOOGLE_SECRET_CONTEXT } from "@/lib/auth/google";
import { RESEND_CONTEXT, SMTP_CONTEXT } from "@/lib/email";
import { TURNSTILE_CONTEXT } from "@/lib/turnstile";

/**
 * Re-seal every stored secret under the current master key (BP §2.3
 * keys:rotate-master). Safe to run repeatedly: values already on the current
 * version are skipped.
 */
export type RotationReport = { apiKeys: number; totpSecrets: number; settingsSecrets: number; version: number };

export async function rotateMasterKey(): Promise<RotationReport> {
  const version = currentKeyVersion();
  const report: RotationReport = { apiKeys: 0, totpSecrets: 0, settingsSecrets: 0, version };

  const keys = await db
    .select({ id: apiKeys.id, ciphertext: apiKeys.ciphertext, iv: apiKeys.iv, authTag: apiKeys.authTag, keyVersion: apiKeys.keyVersion })
    .from(apiKeys)
    .where(ne(apiKeys.keyVersion, version));
  for (const key of keys) {
    const context = `api_key:${key.id}`;
    const fresh = seal(open({ v: key.keyVersion, iv: key.iv, tag: key.authTag, ct: key.ciphertext }, context), context);
    await db.update(apiKeys).set({ ciphertext: fresh.ct, iv: fresh.iv, authTag: fresh.tag, keyVersion: fresh.v }).where(eq(apiKeys.id, key.id));
    report.apiKeys++;
  }

  for (const row of await db.select().from(userTotp)) {
    const context = `totp:${row.userId}`;
    const sealed = JSON.parse(row.secret) as SealedValue;
    const fresh = resealIfStale(sealed, context);
    if (fresh) {
      await db.update(userTotp).set({ secret: JSON.stringify(fresh) }).where(eq(userTotp.userId, row.userId));
      report.totpSecrets++;
    }
  }

  await db.transaction(async (tx) => {
    const [settings] = await tx.select().from(appSettings).where(eq(appSettings.id, 1)).for("update");
    if (!settings) return;
    const patch: Partial<typeof appSettings.$inferInsert> = {};
    const turnstile = settings.turnstileSecret && resealIfStale(settings.turnstileSecret, TURNSTILE_CONTEXT);
    if (turnstile) patch.turnstileSecret = turnstile;
    const google = settings.googleClientSecret && resealIfStale(settings.googleClientSecret, GOOGLE_SECRET_CONTEXT);
    if (google) patch.googleClientSecret = google;
    const email = settings.email as EmailSettings;
    if (email.provider === "resend") {
      const apiKey = resealIfStale(email.apiKey, RESEND_CONTEXT);
      if (apiKey) patch.email = { ...email, apiKey };
    } else if (email.provider === "smtp" && email.password) {
      const password = resealIfStale(email.password, SMTP_CONTEXT);
      if (password) patch.email = { ...email, password };
    }
    const count = Object.keys(patch).length;
    if (count) {
      await tx.update(appSettings).set(patch).where(eq(appSettings.id, 1));
      report.settingsSecrets += count;
    }
  });
  return report;
}
