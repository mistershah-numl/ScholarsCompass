import { z } from "zod";
import { ACCESS_MODES, FEATURE_FLAG_STATES, FEATURE_FLAGS } from "@/lib/constants";

export const accessFormSchema = z.object({
  accessMode: z.enum(ACCESS_MODES),
  maintenanceMode: z.boolean(),
  maintenanceMessage: z.string().trim().max(1000, "Use at most 1000 characters"),
});

export const featureFlagsSchema = z.object(
  Object.fromEntries(FEATURE_FLAGS.map((f) => [f, z.enum(FEATURE_FLAG_STATES)])) as Record<
    (typeof FEATURE_FLAGS)[number],
    z.ZodEnum<{ on: "on"; admins: "admins"; off: "off" }>
  >,
);

export const inviteFormSchema = z.object({
  maxUses: z.coerce.number<string | number>().int().min(1, "At least 1").max(10_000, "At most 10,000"),
  expiresInDays: z.coerce.number<string | number>().int().min(0, "Use 0 for no expiry").max(365, "At most 365 days"),
  note: z.string().trim().max(200, "Use at most 200 characters"),
});

export const allowlistFormSchema = z.object({ pattern: z.string().trim().min(1, "Enter an email or domain").max(254) });
