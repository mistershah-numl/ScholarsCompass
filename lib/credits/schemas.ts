import { z } from "zod";
import { CREDIT_ACTIONS, CREDIT_POOLS } from "./constants";

const costField = z
  .string()
  .trim()
  .regex(/^(\d{1,6}(\.\d{1,2})?)?$/, "A number with up to 2 decimals, or blank for free");

export const costsFormSchema = z.object(Object.fromEntries(CREDIT_ACTIONS.map((a) => [a, costField])) as Record<(typeof CREDIT_ACTIONS)[number], typeof costField>);
export type CostsFormInput = z.infer<typeof costsFormSchema>;

export const adjustCreditsSchema = z.object({
  pool: z.enum(CREDIT_POOLS),
  amount: z
    .string()
    .trim()
    .regex(/^-?\d{1,6}(\.\d{1,2})?$/, "A number such as 10 or -2.5")
    .refine((v) => Number(v) !== 0, "Not zero"),
  note: z.string().trim().min(3, "Say why").max(300),
});
