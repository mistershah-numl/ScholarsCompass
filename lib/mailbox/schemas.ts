import { z } from "zod";

const domain = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, "Use a domain like mcgill.ca");

export const scanSettingsSchema = z.object({
  label: z.string().trim().min(1, "Give it a name").max(60),
  keywords: z.array(z.string().trim().min(2).max(60)).min(1, "Add at least one keyword").max(40),
  since: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"),
  domains: z.array(domain).max(50),
});
export type ScanSettingsInput = z.infer<typeof scanSettingsSchema>;
