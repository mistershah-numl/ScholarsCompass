import "server-only";
import { and, eq } from "drizzle-orm";
import { isAiProvider, type KeyProvider } from "@/lib/ai/constants";
import { db } from "@/lib/db";
import { apiKeys } from "@/lib/db/schema";
import { isEmailConfigured } from "@/lib/email";
import type { AppSettings } from "@/lib/settings";
import { isStorageConfigured } from "@/lib/storage";
import type { LegalFacts } from "./index";

export async function legalFacts(settings: AppSettings): Promise<LegalFacts> {
  const rows = await db
    .selectDistinct({ provider: apiKeys.provider })
    .from(apiKeys)
    .where(and(eq(apiKeys.ownerType, "platform"), eq(apiKeys.status, "active")));
  return {
    aiProviders: rows.map((r) => r.provider as KeyProvider).filter(isAiProvider),
    storageConfigured: isStorageConfigured(),
    emailConfigured: isEmailConfigured(settings.email),
    googleSignIn: Boolean(settings.googleClientId && settings.googleClientSecret),
    turnstile: Boolean(settings.turnstileSiteKey && settings.turnstileSecret),
  };
}

/** "Last updated" is the settings timestamp, since the generated text follows the settings. */
export function legalUpdated(settings: AppSettings): string {
  return new Intl.DateTimeFormat("en", { dateStyle: "long", timeZone: "UTC" }).format(settings.updatedAt);
}
