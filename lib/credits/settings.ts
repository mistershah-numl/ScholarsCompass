import { z } from "zod";
import { CREDIT_ACTIONS } from "./constants";

/** `app_settings.credits`: per-action costs and plan rules (SPEC §M). Nothing is seeded: a missing cost is free. */
const cost = z.number().min(0).max(100_000).multipleOf(0.01);

export const creditSettingsSchema = z.object({
  costs: z.partialRecord(z.enum(CREDIT_ACTIONS), cost).default({}),
  /** SPEC §M.2: unused credits carry over at plan end unless this is on. */
  expireUnusedAtPlanEnd: z.boolean().default(false),
  /** Plan new users get (Phase 9); null = none. */
  defaultPlanId: z.string().uuid().nullable().default(null),
  /** Shown on the payment page next to the amount. */
  exchangeNote: z.string().max(500).default(""),
});
export type CreditSettings = z.infer<typeof creditSettingsSchema>;

export function parseCreditSettings(value: unknown): CreditSettings {
  const parsed = creditSettingsSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : creditSettingsSchema.parse({});
}
