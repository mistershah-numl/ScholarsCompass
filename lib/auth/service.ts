import { and, eq, gt, isNull, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { invites, passwordResetTokens, recoveryCodes, sessions, userRoles, users, userTotp } from "@/lib/db/schema";
import { openFromText, randomToken, sealToText, sha256 } from "@/lib/crypto/secretbox";
import { burnPasswordCheck, hashPassword, verifyPassword } from "@/lib/auth/password";
import { generateRecoveryCodes, hashRecoveryCode } from "@/lib/auth/recovery-codes";
import { generateTotpSecret, verifyTotp } from "@/lib/auth/totp";

/** Account operations shared by pages, actions, CLI scripts and tests. */

export const normalizeEmail = (email: string) => email.trim().toLowerCase();
const totpContext = (userId: string) => `totp:${userId}`;

export class AccountError extends Error {
  constructor(
    public readonly code: "email_taken" | "invite_invalid" | "owner_exists" | "invalid_code" | "token_invalid",
    message: string,
  ) {
    super(message);
    this.name = "AccountError";
  }
}

// --- Invites --------------------------------------------------------------

export type InviteLookup =
  | { valid: true; id: string }
  | { valid: false; reason: "missing" | "unknown" | "expired" | "used_up" | "revoked" };

export async function lookupInvite(code: string | null | undefined, now = new Date()): Promise<InviteLookup> {
  if (!code?.trim()) return { valid: false, reason: "missing" };
  const [row] = await db.select().from(invites).where(eq(invites.codeHash, sha256(code.trim()))).limit(1);
  if (!row) return { valid: false, reason: "unknown" };
  if (row.revokedAt) return { valid: false, reason: "revoked" };
  if (row.expiresAt && row.expiresAt <= now) return { valid: false, reason: "expired" };
  if (row.uses >= row.maxUses) return { valid: false, reason: "used_up" };
  return { valid: true, id: row.id };
}

export async function createInvite(input: {
  createdBy: string;
  maxUses: number;
  expiresAt: Date | null;
  note?: string | null;
}): Promise<{ id: string; code: string }> {
  const code = randomToken(18);
  const [row] = await db
    .insert(invites)
    .values({
      codeHash: sha256(code),
      codeHint: code.slice(-4),
      maxUses: input.maxUses,
      expiresAt: input.expiresAt,
      note: input.note ?? null,
      createdBy: input.createdBy,
    })
    .returning({ id: invites.id });
  return { id: row.id, code };
}

// --- Registration & login -------------------------------------------------

export async function registerUser(input: {
  email: string;
  name: string;
  password: string;
  /** Invite code to consume atomically, when the access decision requires it. */
  inviteCode?: string | null;
  consumeInvite: boolean;
}): Promise<{ id: string; email: string }> {
  const email = normalizeEmail(input.email);
  const passwordHash = await hashPassword(input.password);
  return db.transaction(async (tx) => {
    let inviteId: string | null = null;
    if (input.consumeInvite) {
      // Atomic: concurrent signups can never exceed max_uses.
      const [consumed] = await tx
        .update(invites)
        .set({ uses: sql`${invites.uses} + 1` })
        .where(
          and(
            eq(invites.codeHash, sha256((input.inviteCode ?? "").trim())),
            isNull(invites.revokedAt),
            or(isNull(invites.expiresAt), gt(invites.expiresAt, new Date())),
            sql`${invites.uses} < ${invites.maxUses}`,
          ),
        )
        .returning({ id: invites.id });
      if (!consumed) throw new AccountError("invite_invalid", "This invite is no longer valid.");
      inviteId = consumed.id;
    }
    const inserted = await tx
      .insert(users)
      .values({ email, name: input.name.trim(), passwordHash, invitedByInviteId: inviteId })
      .onConflictDoNothing({ target: users.email })
      .returning({ id: users.id, email: users.email });
    if (!inserted[0]) throw new AccountError("email_taken", "An account with this email already exists.");
    return inserted[0];
  });
}

/** Returns the user id when the email/password pair is correct. Constant-ish time. */
export async function authenticatePassword(email: string, password: string): Promise<string | null> {
  const [user] = await db
    .select({ id: users.id, passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.email, normalizeEmail(email)))
    .limit(1);
  if (!user?.passwordHash) {
    await burnPasswordCheck(password);
    return null;
  }
  return (await verifyPassword(user.passwordHash, password)) ? user.id : null;
}

export async function setPassword(userId: string, password: string): Promise<void> {
  await db.update(users).set({ passwordHash: await hashPassword(password), updatedAt: new Date() }).where(eq(users.id, userId));
}

// --- Two-factor -----------------------------------------------------------

/** Start (or restart) enrolment: a new secret, not yet enabled. Fails if 2FA is already on. */
export async function beginTotpEnrollment(userId: string): Promise<string> {
  const [existing] = await db.select({ enabledAt: userTotp.enabledAt }).from(userTotp).where(eq(userTotp.userId, userId));
  if (existing?.enabledAt) throw new AccountError("invalid_code", "Two-factor authentication is already enabled.");
  const secret = generateTotpSecret();
  const sealed = sealToText(secret, totpContext(userId));
  await db
    .insert(userTotp)
    .values({ userId, secret: sealed })
    .onConflictDoUpdate({ target: userTotp.userId, set: { secret: sealed, enabledAt: null, lastUsedStep: null, createdAt: new Date() } });
  return secret;
}

/**
 * The pending secret for the enrolment screen, created if missing. Never replaces an existing
 * pending secret, so concurrent renders (refresh + prefetch) all show the same QR code.
 */
export async function ensurePendingTotpSecret(userId: string): Promise<string> {
  await db
    .insert(userTotp)
    .values({ userId, secret: sealToText(generateTotpSecret(), totpContext(userId)) })
    .onConflictDoNothing({ target: userTotp.userId });
  const [row] = await db.select().from(userTotp).where(eq(userTotp.userId, userId));
  if (!row || row.enabledAt) throw new AccountError("invalid_code", "Two-factor authentication is already enabled.");
  return openFromText(row.secret, totpContext(userId));
}

export async function getPendingTotpSecret(userId: string): Promise<string | null> {
  const [row] = await db.select().from(userTotp).where(eq(userTotp.userId, userId));
  if (!row || row.enabledAt) return null;
  return openFromText(row.secret, totpContext(userId));
}

/** Confirm enrolment with a first valid code. Returns the one-time recovery codes. */
export async function confirmTotpEnrollment(userId: string, code: string, now = Date.now()): Promise<string[]> {
  const [row] = await db.select().from(userTotp).where(eq(userTotp.userId, userId));
  if (!row || row.enabledAt) throw new AccountError("invalid_code", "Start the two-factor setup again.");
  const step = verifyTotp(openFromText(row.secret, totpContext(userId)), code, null, now);
  if (step === null) throw new AccountError("invalid_code", "That code is not valid. Check your device clock and try again.");
  const codes = generateRecoveryCodes();
  await db.transaction(async (tx) => {
    await tx.update(userTotp).set({ enabledAt: new Date(now), lastUsedStep: step }).where(eq(userTotp.userId, userId));
    await tx.delete(recoveryCodes).where(eq(recoveryCodes.userId, userId));
    await tx.insert(recoveryCodes).values(codes.map((c) => ({ userId, codeHash: hashRecoveryCode(c) })));
  });
  return codes;
}

/**
 * Verify a TOTP code or a recovery code. TOTP replay is prevented atomically
 * (the step must be newer than the last used one); recovery codes are single-use.
 */
export async function verifySecondFactor(
  userId: string,
  input: string,
  now = Date.now(),
): Promise<{ ok: true; method: "totp" | "recovery" } | { ok: false }> {
  const value = input.trim();
  if (/^\d{3}\s?\d{3}$/.test(value)) {
    const [row] = await db.select().from(userTotp).where(eq(userTotp.userId, userId));
    if (!row?.enabledAt) return { ok: false };
    const step = verifyTotp(openFromText(row.secret, totpContext(userId)), value, row.lastUsedStep, now);
    if (step === null) return { ok: false };
    const updated = await db
      .update(userTotp)
      .set({ lastUsedStep: step })
      .where(and(eq(userTotp.userId, userId), or(isNull(userTotp.lastUsedStep), sql`${userTotp.lastUsedStep} < ${step}`)))
      .returning({ userId: userTotp.userId });
    return updated.length ? { ok: true, method: "totp" } : { ok: false };
  }
  const used = await db
    .update(recoveryCodes)
    .set({ usedAt: new Date(now) })
    .where(and(eq(recoveryCodes.userId, userId), eq(recoveryCodes.codeHash, hashRecoveryCode(value)), isNull(recoveryCodes.usedAt)))
    .returning({ id: recoveryCodes.id });
  return used.length ? { ok: true, method: "recovery" } : { ok: false };
}

export async function regenerateRecoveryCodes(userId: string): Promise<string[]> {
  const codes = generateRecoveryCodes();
  await db.transaction(async (tx) => {
    await tx.delete(recoveryCodes).where(eq(recoveryCodes.userId, userId));
    await tx.insert(recoveryCodes).values(codes.map((c) => ({ userId, codeHash: hashRecoveryCode(c) })));
  });
  return codes;
}

export async function remainingRecoveryCodes(userId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(recoveryCodes)
    .where(and(eq(recoveryCodes.userId, userId), isNull(recoveryCodes.usedAt)));
  return row?.n ?? 0;
}

/** Remove 2FA entirely (user opt-out, or `admin:reset-2fa`). Also signs the user out everywhere. */
export async function removeTotp(userId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(userTotp).where(eq(userTotp.userId, userId));
    await tx.delete(recoveryCodes).where(eq(recoveryCodes.userId, userId));
    await tx.delete(sessions).where(eq(sessions.userId, userId));
  });
}

// --- Password reset ---------------------------------------------------------

export const RESET_TOKEN_TTL_MS = 60 * 60 * 1000;

export async function createPasswordResetToken(userId: string, now = Date.now()): Promise<string> {
  const token = randomToken(32);
  await db.insert(passwordResetTokens).values({ id: sha256(token), userId, expiresAt: new Date(now + RESET_TOKEN_TTL_MS) });
  return token;
}

/** Look up a reset token without consuming it (to validate the new password first). */
export async function peekPasswordResetToken(token: string): Promise<{ userId: string; email: string } | null> {
  const [row] = await db
    .select({ userId: passwordResetTokens.userId, email: users.email })
    .from(passwordResetTokens)
    .innerJoin(users, eq(users.id, passwordResetTokens.userId))
    .where(and(eq(passwordResetTokens.id, sha256(token)), isNull(passwordResetTokens.usedAt), gt(passwordResetTokens.expiresAt, new Date())))
    .limit(1);
  return row ?? null;
}

/** Consume a reset token, set the new password, and sign out every session. */
export async function resetPasswordWithToken(token: string, newPassword: string): Promise<string> {
  const passwordHash = await hashPassword(newPassword);
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(passwordResetTokens)
      .set({ usedAt: new Date() })
      .where(and(eq(passwordResetTokens.id, sha256(token)), isNull(passwordResetTokens.usedAt), gt(passwordResetTokens.expiresAt, new Date())))
      .returning({ userId: passwordResetTokens.userId });
    if (!row) throw new AccountError("token_invalid", "This reset link is invalid or has expired.");
    await tx.update(users).set({ passwordHash, updatedAt: new Date() }).where(eq(users.id, row.userId));
    await tx.delete(sessions).where(eq(sessions.userId, row.userId));
    await tx.delete(passwordResetTokens).where(and(eq(passwordResetTokens.userId, row.userId), isNull(passwordResetTokens.usedAt)));
    return row.userId;
  });
}

// --- Roles ---------------------------------------------------------------

export async function findOwnerId(): Promise<string | null> {
  const [row] = await db.select({ userId: userRoles.userId }).from(userRoles).where(eq(userRoles.role, "owner")).limit(1);
  return row?.userId ?? null;
}

export async function findUserByEmail(email: string) {
  const [row] = await db
    .select({ id: users.id, email: users.email, name: users.name, role: userRoles.role, status: users.status })
    .from(users)
    .leftJoin(userRoles, eq(userRoles.userId, users.id))
    .where(eq(users.email, normalizeEmail(email)))
    .limit(1);
  return row ?? null;
}

export async function isTotpEnabled(userId: string): Promise<boolean> {
  const [row] = await db.select({ enabledAt: userTotp.enabledAt }).from(userTotp).where(eq(userTotp.userId, userId));
  return Boolean(row?.enabledAt);
}
