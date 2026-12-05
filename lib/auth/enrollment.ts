import "server-only";
import { ensurePendingTotpSecret } from "@/lib/auth/service";
import { totpQrDataUrl, totpUri } from "@/lib/auth/totp";

/** The pending secret (creating one if needed) plus its QR code, for the enrolment screen. */
export async function prepareEnrollment(user: { id: string; email: string }, issuer: string) {
  const secret = await ensurePendingTotpSecret(user.id);
  return { secret, qrDataUrl: await totpQrDataUrl(totpUri(secret, issuer, user.email)) };
}
