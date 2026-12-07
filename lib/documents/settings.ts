import { z } from "zod";
import { DEFAULT_MAX_FILE_MB, DEFAULT_QUOTA_MB } from "./constants";

/** `app_settings.documents`: upload limits (SPEC §J.1). Plans may override the quota (Phase 9). */
export const documentSettingsSchema = z.object({
  maxFileMb: z.number().int().min(1).max(100).default(DEFAULT_MAX_FILE_MB),
  defaultQuotaMb: z.number().int().min(0).max(100_000).default(DEFAULT_QUOTA_MB),
});
export type DocumentSettings = z.infer<typeof documentSettingsSchema>;

export function parseDocumentSettings(value: unknown): DocumentSettings {
  const parsed = documentSettingsSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : documentSettingsSchema.parse({});
}
