import { z } from "zod";

const money = z.coerce.number<string | number>().min(0).max(10_000_000).multipleOf(0.01);
const currency = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, "Use a 3-letter code like USD");

export const proofSchema = z.object({
  amountPaid: money,
  currencyPaid: currency,
  accountId: z.string().uuid("Choose the account you paid"),
  transactionId: z.string().trim().min(3, "Enter the transaction ID or reference").max(120),
  paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick the payment date"),
  note: z.string().trim().max(1000).default(""),
  reply: z.string().trim().max(2000).default(""),
});

export const planFormSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(1000).default(""),
  active: z.boolean().default(true),
  sortOrder: z.coerce.number<string | number>().int().min(0).max(999).default(0),
  priceAmount: money,
  currency,
  durationDays: z.coerce.number<string | number>().int().min(1).max(3650).optional().catch(undefined),
  creditsGeneral: money.default(0),
  creditsCoach: money.default(0),
  storageQuotaMb: z.coerce.number<string | number>().int().min(0).max(1_000_000).optional().catch(undefined),
  deepDiscovery: z.boolean().default(true),
  autoRecommendations: z.boolean().default(true),
  maxRunsPerDay: z.coerce.number<string | number>().int().min(0).max(1000).optional().catch(undefined),
  recommended: z.boolean().default(false),
});
export type PlanFormInput = z.input<typeof planFormSchema>;

export const accountFormSchema = z.object({
  label: z.string().trim().min(2).max(80),
  bankName: z.string().trim().max(120).default(""),
  accountTitle: z.string().trim().max(120).default(""),
  accountNumber: z.string().trim().max(80).default(""),
  iban: z.string().trim().max(60).default(""),
  wallet: z.string().trim().max(200).default(""),
  instructions: z.string().trim().max(2000).default(""),
  active: z.boolean().default(true),
  sortOrder: z.coerce.number<string | number>().int().min(0).max(999).default(0),
});

export const planSettingsSchema = z.object({
  defaultPlanId: z.string().uuid().or(z.literal("")).default(""),
  expireUnusedAtPlanEnd: z.boolean().default(false),
  exchangeNote: z.string().trim().max(500).default(""),
});

export const reviewSchema = z.object({ text: z.string().trim().min(3, "Write a short reason").max(2000) });
