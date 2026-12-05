import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { userRoles, users, type SetupStep } from "@/lib/db/schema";
import { getEnv } from "@/lib/env";
import { hashPassword } from "@/lib/auth/password";
import { AccountError, findOwnerId, isTotpEnabled, normalizeEmail } from "@/lib/auth/service";
import { safeEqual, sign } from "@/lib/crypto/secretbox";
import type { AppSettings } from "@/lib/settings";

/** One-hour proof that the visitor entered SETUP_TOKEN (BP §2.1). */
export const SETUP_GRANT_COOKIE = "sc_setup_grant";
export const SETUP_GRANT_TTL_MS = 60 * 60 * 1000;

export function checkSetupToken(input: string): boolean {
  return safeEqual(input.trim(), getEnv().SETUP_TOKEN);
}

export function createSetupGrant(now = Date.now()): string {
  const exp = String(now + SETUP_GRANT_TTL_MS);
  return `${exp}.${sign(`setup-grant:${exp}`)}`;
}

export function verifySetupGrant(value: string | undefined, now = Date.now()): boolean {
  if (!value) return false;
  const [exp, sig] = value.split(".");
  if (!exp || !sig || !/^\d+$/.test(exp) || Number(exp) <= now) return false;
  return safeEqual(sig, sign(`setup-grant:${exp}`));
}

/** The wizard step to show, derived from real state so a refresh resumes correctly. */
export async function resolveSetupStep(settings: AppSettings): Promise<{ step: SetupStep; ownerId: string | null }> {
  if (settings.setupCompletedAt) return { step: "done", ownerId: await findOwnerId() };
  const ownerId = await findOwnerId();
  if (!ownerId) return { step: "owner", ownerId: null };
  if (!(await isTotpEnabled(ownerId))) return { step: "owner_2fa", ownerId };
  const later: SetupStep[] = ["identity", "access", "ai_keys", "ai_policy", "ai_models", "health"];
  return { step: later.includes(settings.setupStep) ? settings.setupStep : "identity", ownerId };
}

/** Create the single owner account. The unique index makes a second owner impossible. */
export async function createOwner(input: { email: string; name: string; password: string }): Promise<string> {
  const passwordHash = await hashPassword(input.password);
  return db.transaction(async (tx) => {
    const existingOwner = await tx.select({ userId: userRoles.userId }).from(userRoles).where(eq(userRoles.role, "owner")).limit(1);
    if (existingOwner.length) throw new AccountError("owner_exists", "An owner account already exists.");
    const [user] = await tx
      .insert(users)
      .values({ email: normalizeEmail(input.email), name: input.name.trim(), passwordHash, emailVerifiedAt: new Date() })
      .onConflictDoNothing({ target: users.email })
      .returning({ id: users.id });
    if (!user) throw new AccountError("email_taken", "An account with this email already exists.");
    await tx.insert(userRoles).values({ userId: user.id, role: "owner" });
    return user.id;
  });
}
