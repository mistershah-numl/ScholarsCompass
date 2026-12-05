import { z } from "zod";
import { AI_FEATURES, AI_PROVIDERS, KEY_POLICIES, KEY_PROVIDERS, USER_AI_OVERRIDES } from "./constants";

/** Form schemas shared by client forms and Server Actions. */

export const addKeySchema = z.object({
  provider: z.enum(KEY_PROVIDERS, { error: "Choose a provider" }),
  label: z.string().trim().max(80, "Use at most 80 characters").default(""),
  secret: z
    .string()
    .trim()
    .min(16, "Paste the full API key")
    .max(512, "That is too long for an API key")
    .refine((v) => !/\s/.test(v), "API keys cannot contain spaces"),
  acknowledge: z.boolean().default(false),
});
export type AddKeyInput = z.input<typeof addKeySchema>;

const optionalMoney = z
  .union([z.number(), z.string()])
  .transform((v) => (v === "" ? null : Number(v)))
  .refine((v) => v === null || (Number.isFinite(v) && v >= 0 && v <= 100_000), "Enter an amount between 0 and 100000, or leave empty")
  .nullable();

export const updateKeySchema = z.object({
  label: z.string().trim().min(1, "Enter a label").max(80),
  monthlyCapUsd: optionalMoney.optional(),
  preferredModel: z.string().trim().max(200).nullable().optional(),
});
export type UpdateKeyInput = z.input<typeof updateKeySchema>;

const nullableNumber = (max: number, int = false) =>
  z
    .union([z.number(), z.string()])
    .transform((v) => (v === "" || v === null ? null : Number(v)))
    .refine((v) => v === null || (Number.isFinite(v) && v >= 0 && v <= max && (!int || Number.isInteger(v))), `Enter a number from 0 to ${max}, or leave empty`)
    .nullable();

export const policyFormSchema = z.object({
  defaultPolicy: z.enum(KEY_POLICIES),
  featurePolicies: z.partialRecord(z.enum(AI_FEATURES), z.enum([...KEY_POLICIES, "inherit"])),
  byokExemptFromCredits: z.boolean(),
  fallbackToPlatformOnUserKeyFailure: z.boolean(),
  elevatedBypassLimits: z.boolean(),
  platformMonthlyBudgetUsd: nullableNumber(1_000_000),
  perUserDailyBudgetUsd: nullableNumber(1_000_000),
  perUserDailyRequests: nullableNumber(1_000_000, true),
  storePromptBodies: z.boolean(),
  logRetentionDays: z.coerce.number().int().min(1, "At least 1 day").max(365, "At most 365 days"),
});
export type PolicyFormInput = z.input<typeof policyFormSchema>;

export const modelConfigSchema = z.object({
  feature: z.enum(AI_FEATURES),
  provider: z.enum(AI_PROVIDERS),
  model: z.string().trim().min(1, "Enter a model ID").max(200),
  temperature: nullableNumber(2),
  maxOutputTokens: z.coerce.number().int().min(1).max(200_000),
  timeoutMs: z.coerce.number().int().min(5_000).max(900_000),
});
export type ModelConfigInput = z.input<typeof modelConfigSchema>;

export const byokModelsSchema = z.object({
  provider: z.enum(AI_PROVIDERS),
  models: z
    .string()
    .max(5_000)
    .transform((v) => [...new Set(v.split(/[\n,]/).map((m) => m.trim()).filter(Boolean))].slice(0, 50)),
});

export const priceSchema = z.object({
  provider: z.enum(AI_PROVIDERS),
  model: z.string().trim().min(1, "Enter a model ID").max(200),
  inputPerMtok: z.coerce.number().min(0, "Cannot be negative").max(10_000),
  outputPerMtok: z.coerce.number().min(0, "Cannot be negative").max(10_000),
});
export type PriceInput = z.input<typeof priceSchema>;

export const userOverrideSchema = z.object({ userId: z.string().uuid(), override: z.enum(USER_AI_OVERRIDES) });

export const revealSchema = z.object({
  keyId: z.string().uuid(),
  password: z.string().min(1, "Enter your password").max(200),
  code: z.string().trim().regex(/^\d{3}\s?\d{3}$/, "Enter the 6-digit code from your authenticator app"),
  reason: z.string().trim().min(10, "Explain why (at least 10 characters)").max(500),
});
export type RevealInput = z.input<typeof revealSchema>;

/** Setup wizard step 5. */
export const setupPolicySchema = z.object({
  defaultPolicy: z.enum(KEY_POLICIES),
  platformMonthlyBudgetUsd: nullableNumber(1_000_000),
});

/** Setup wizard step 6. */
export const setupModelSchema = z.object({
  provider: z.enum(AI_PROVIDERS),
  model: z.string().trim().min(1, "Enter a model ID").max(200),
});
