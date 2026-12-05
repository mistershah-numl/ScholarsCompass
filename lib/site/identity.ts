import { z } from "zod";
import { randomToken } from "@/lib/crypto/secretbox";
import type { AuditActor } from "@/lib/audit";
import { logger } from "@/lib/logger";
import { getSettings, updateSettings, type SettingsPatch } from "@/lib/settings";
import { deleteObject, isStorageConfigured, putObject } from "@/lib/storage";
import { detectImageType, IMAGE_TYPES } from "@/lib/uploads/image";

export { CURRENCIES } from "@/lib/constants";

export const MAX_LOGO_BYTES = 1024 * 1024;

export const identitySchema = z.object({
  siteName: z.string().trim().min(1, "Enter a name").max(60, "Use at most 60 characters"),
  supportEmail: z
    .string()
    .trim()
    .max(254)
    .refine((v) => v === "" || z.string().email().safeParse(v).success, "Enter a valid email address")
    .optional(),
  defaultCurrency: z.string().regex(/^[A-Z]{3}$/, "Choose a currency"),
  removeLogo: z.boolean().optional(),
});
export type IdentityInput = z.infer<typeof identitySchema>;

export class IdentityError extends Error {
  constructor(public readonly field: string, message: string) {
    super(message);
  }
}

/** Save site identity; uploads/replaces the logo in object storage when a file is given. */
export async function saveIdentity(
  input: IdentityInput,
  logo: File | null,
  actor: AuditActor,
  meta: { ip?: string | null; userAgent?: string | null },
): Promise<void> {
  const settings = await getSettings();
  const patch: SettingsPatch = {
    siteName: input.siteName,
    supportEmail: input.supportEmail ? input.supportEmail.toLowerCase() : null,
    defaultCurrency: input.defaultCurrency,
  };
  let oldKey: string | null = null;

  if (logo && logo.size > 0) {
    if (!isStorageConfigured()) throw new IdentityError("logo", "File storage is not configured, so a logo cannot be uploaded yet.");
    if (logo.size > MAX_LOGO_BYTES) throw new IdentityError("logo", "The logo must be 1 MB or smaller.");
    const bytes = new Uint8Array(await logo.arrayBuffer());
    const type = detectImageType(bytes);
    if (!type) throw new IdentityError("logo", "Upload a PNG, JPEG or WebP image.");
    const key = `site/logo-${randomToken(9)}.${IMAGE_TYPES[type].ext}`;
    await putObject(key, bytes, type);
    patch.logoKey = key;
    oldKey = settings.logoKey;
  } else if (input.removeLogo && settings.logoKey) {
    patch.logoKey = null;
    oldKey = settings.logoKey;
  }

  await updateSettings(patch, actor, meta, "settings.identity_update");
  if (oldKey) {
    await deleteObject(oldKey).catch((err) => logger.warn({ err }, "could not delete old logo"));
  }
}
