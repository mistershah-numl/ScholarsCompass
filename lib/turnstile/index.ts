import { open } from "@/lib/crypto/secretbox";
import type { AppSettings } from "@/lib/settings";

export const TURNSTILE_CONTEXT = "turnstile:secret";

export function isTurnstileEnabled(settings: AppSettings): boolean {
  return Boolean(settings.turnstileSiteKey && settings.turnstileSecret);
}

/** Server-side verification of a Cloudflare Turnstile token. */
export async function verifyTurnstile(settings: AppSettings, token: string | undefined, ip: string | null): Promise<boolean> {
  if (!isTurnstileEnabled(settings)) return true;
  if (!token) return false;
  const body = new URLSearchParams({ secret: open(settings.turnstileSecret!, TURNSTILE_CONTEXT), response: token });
  if (ip) body.set("remoteip", ip);
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body,
      signal: AbortSignal.timeout(8000),
    });
    const data = (await res.json()) as { success?: boolean };
    return data.success === true;
  } catch {
    return false;
  }
}
