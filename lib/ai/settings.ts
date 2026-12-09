import { z } from "zod";
import { AI_FEATURES, AI_PROVIDERS, KEY_POLICIES, type AiFeature, type KeyPolicy } from "./constants";

/**
 * Instance-wide AI settings stored in `app_settings.ai` (jsonb). Parsing fills
 * defaults, so an empty object means "fresh install defaults".
 */
const money = z.number().min(0).max(1_000_000).nullable();

export const aiSettingsSchema = z.object({
  defaultPolicy: z.enum(KEY_POLICIES).default("hybrid"),
  featurePolicies: z.partialRecord(z.enum(AI_FEATURES), z.enum(KEY_POLICIES)).default({}),
  /** BYOK requests never count against platform limits or credits. */
  byokExemptFromCredits: z.boolean().default(true),
  /** If a user's key fails, retry with the platform key (off: never spend the owner's money silently). */
  fallbackToPlatformOnUserKeyFailure: z.boolean().default(false),
  /** Owner and admins ignore per-user daily limits. */
  elevatedBypassLimits: z.boolean().default(true),
  platformMonthlyBudgetUsd: money.default(null),
  perUserDailyBudgetUsd: money.default(null),
  perUserDailyRequests: z.number().int().min(0).max(1_000_000).nullable().default(null),
  /** Owner-only switch (BP §5.3). */
  allowAdminKeyReveal: z.boolean().default(false),
  /** Store full prompts and responses (BP §5.4). */
  storePromptBodies: z.boolean().default(false),
  logRetentionDays: z.number().int().min(1).max(365).default(30),
  /** Admin-approved models users may pick for their own keys; the first is the default. */
  byokModels: z.partialRecord(z.enum(AI_PROVIDERS), z.array(z.string().min(1).max(200)).max(50)).default({}),
  /** Month ("YYYY-MM") for which the budget alert was already sent. */
  budgetAlertMonth: z.string().nullable().default(null),
  /** Month for which the 80% budget warning was already sent. */
  budgetWarnMonth: z.string().nullable().default(null),
});

export type AiSettings = z.infer<typeof aiSettingsSchema>;

export function parseAiSettings(value: unknown): AiSettings {
  const parsed = aiSettingsSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : aiSettingsSchema.parse({});
}

export function policyForFeature(settings: AiSettings, feature: AiFeature | "search"): KeyPolicy {
  if (feature === "search") return settings.defaultPolicy;
  return settings.featurePolicies[feature] ?? settings.defaultPolicy;
}
