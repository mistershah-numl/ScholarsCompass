import { and, eq, gt, lt, ne, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { sessions, userRoles, users, userTotp, type ElevatedRole } from "@/lib/db/schema";
import { randomToken, sha256 } from "@/lib/crypto/secretbox";

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** Renew expiry and last-seen at most this often, to avoid a write per request. */
const TOUCH_INTERVAL_MS = 5 * 60 * 1000;
export const FRESH_MFA_WINDOW_MS = 10 * 60 * 1000;

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  status: "active" | "suspended" | "banned";
  statusReason: string | null;
  role: ElevatedRole | null;
  totpEnabled: boolean;
};

export type SessionRecord = {
  id: string;
  userId: string;
  expiresAt: Date;
  lastSeenAt: Date;
  mfaVerifiedAt: Date | null;
};

export type ValidatedSession = { session: SessionRecord; user: SessionUser };

export async function createSession(
  userId: string,
  meta: { ip?: string | null; userAgent?: string | null; mfaVerified?: boolean },
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomToken(32);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
  await db.insert(sessions).values({
    id: sha256(token),
    userId,
    expiresAt,
    lastSeenAt: now,
    ip: meta.ip ?? null,
    userAgent: meta.userAgent?.slice(0, 400) ?? null,
    mfaVerifiedAt: meta.mfaVerified ? now : null,
  });
  return { token, expiresAt };
}

export async function validateSessionToken(token: string, now = new Date()): Promise<ValidatedSession | null> {
  if (!token || token.length > 100) return null;
  const id = sha256(token);
  const rows = await db
    .select({
      session: {
        id: sessions.id,
        userId: sessions.userId,
        expiresAt: sessions.expiresAt,
        lastSeenAt: sessions.lastSeenAt,
        mfaVerifiedAt: sessions.mfaVerifiedAt,
      },
      user: {
        id: users.id,
        email: users.email,
        name: users.name,
        status: users.status,
        statusReason: users.statusReason,
      },
      role: userRoles.role,
      totpEnabledAt: userTotp.enabledAt,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .leftJoin(userRoles, eq(userRoles.userId, users.id))
    .leftJoin(userTotp, eq(userTotp.userId, users.id))
    .where(eq(sessions.id, id))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  if (row.session.expiresAt.getTime() <= now.getTime()) {
    await db.delete(sessions).where(eq(sessions.id, id));
    return null;
  }
  if (now.getTime() - row.session.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
    const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
    await db.update(sessions).set({ lastSeenAt: now, expiresAt }).where(eq(sessions.id, id));
    await db.update(users).set({ lastActiveAt: now }).where(eq(users.id, row.user.id));
    row.session.lastSeenAt = now;
    row.session.expiresAt = expiresAt;
  }
  return {
    session: row.session,
    user: { ...row.user, role: row.role ?? null, totpEnabled: row.totpEnabledAt !== null },
  };
}

export async function markSessionMfaVerified(sessionId: string, at = new Date()): Promise<void> {
  await db.update(sessions).set({ mfaVerifiedAt: at }).where(eq(sessions.id, sessionId));
}

export async function invalidateSession(sessionId: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.id, sessionId));
}

export async function invalidateSessionToken(token: string): Promise<void> {
  await invalidateSession(sha256(token));
}

/** Revoke every session of a user, optionally keeping one (the caller's). Returns the count. */
export async function invalidateUserSessions(userId: string, exceptSessionId?: string): Promise<number> {
  const deleted = await db
    .delete(sessions)
    .where(exceptSessionId ? and(eq(sessions.userId, userId), ne(sessions.id, exceptSessionId)) : eq(sessions.userId, userId))
    .returning({ id: sessions.id });
  return deleted.length;
}

export async function revokeAllSessions(exceptSessionId?: string): Promise<number> {
  const deleted = await db
    .delete(sessions)
    .where(exceptSessionId ? ne(sessions.id, exceptSessionId) : sql`true`)
    .returning({ id: sessions.id });
  return deleted.length;
}

export async function listUserSessions(userId: string, now = new Date()) {
  return db
    .select({
      id: sessions.id,
      createdAt: sessions.createdAt,
      lastSeenAt: sessions.lastSeenAt,
      ip: sessions.ip,
      userAgent: sessions.userAgent,
      mfaVerifiedAt: sessions.mfaVerifiedAt,
    })
    .from(sessions)
    .where(and(eq(sessions.userId, userId), gt(sessions.expiresAt, now)))
    .orderBy(sql`${sessions.lastSeenAt} desc`);
}

export async function deleteExpiredSessions(now = new Date()): Promise<void> {
  await db.delete(sessions).where(lt(sessions.expiresAt, now));
}

export function hasFreshMfa(session: SessionRecord, now = Date.now()): boolean {
  return session.mfaVerifiedAt !== null && now - session.mfaVerifiedAt.getTime() <= FRESH_MFA_WINDOW_MS;
}

/** True when the user has 2FA enabled but this session has not passed it yet. */
export function isMfaPending(v: ValidatedSession): boolean {
  return v.user.totpEnabled && v.session.mfaVerifiedAt === null;
}
