import { z } from "zod";
import { DOC_CATEGORIES } from "./constants";

export const documentMetaSchema = z.object({
  name: z.string().trim().min(1, "Give it a name").max(200),
  category: z.enum(DOC_CATEGORIES),
  customLabel: z.string().trim().max(60).default(""),
  notes: z.string().trim().max(4000).default(""),
});

export const documentTextSchema = z.object({ text: z.string().max(1_000_000) });

export const documentSettingsFormSchema = z.object({
  maxFileMb: z.coerce.number<string | number>().int().min(1).max(100),
  defaultQuotaMb: z.coerce.number<string | number>().int().min(0).max(100_000),
});
