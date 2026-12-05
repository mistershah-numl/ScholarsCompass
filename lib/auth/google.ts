import { Google } from "arctic";
import { open } from "@/lib/crypto/secretbox";
import type { AppSettings } from "@/lib/settings";

export const GOOGLE_SECRET_CONTEXT = "google:client_secret";

export function isGoogleSignInEnabled(settings: AppSettings): boolean {
  return Boolean(settings.googleClientId && settings.googleClientSecret);
}

export function googleClient(settings: AppSettings, origin: string): Google {
  if (!isGoogleSignInEnabled(settings)) throw new Error("Google sign-in is not configured.");
  return new Google(
    settings.googleClientId!,
    open(settings.googleClientSecret!, GOOGLE_SECRET_CONTEXT),
    `${origin}/api/auth/google/callback`,
  );
}
