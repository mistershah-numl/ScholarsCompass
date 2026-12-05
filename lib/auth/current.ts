import "server-only";
import { cache } from "react";
import { getSessionCookie } from "@/lib/auth/cookies";
import { isMfaPending, validateSessionToken, type ValidatedSession } from "@/lib/auth/sessions";

/** The validated session for this request (memoised per request), or null. */
export const getCurrentSession = cache(async (): Promise<ValidatedSession | null> => {
  const token = await getSessionCookie();
  if (!token) return null;
  return validateSessionToken(token);
});

export { isMfaPending };
