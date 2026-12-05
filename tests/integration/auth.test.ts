/**
 * Phase 1 integration tests against the disposable TEST database.
 * Skipped when TEST_DATABASE_URL is not set.
 */
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { auditEvents, sessions, userRoles, users } from "@/lib/db/schema";
import { hasTestDb, resetDatabase } from "@/tests/helpers/db";
import {
  AccountError,
  authenticatePassword,
  beginTotpEnrollment,
  confirmTotpEnrollment,
  createInvite,
  createPasswordResetToken,
  ensurePendingTotpSecret,
  lookupInvite,
  peekPasswordResetToken,
  registerUser,
  remainingRecoveryCodes,
  resetPasswordWithToken,
  verifySecondFactor,
} from "@/lib/auth/service";
import { createSession, invalidateUserSessions, isMfaPending, validateSessionToken } from "@/lib/auth/sessions";
import { generateTotpCode } from "@/lib/auth/totp";
import { createOwner, resolveSetupStep } from "@/lib/setup";
import { readSettingsFresh, updateSettings } from "@/lib/settings";
import { rateLimit } from "@/lib/rate-limit";
import { recordAudit } from "@/lib/audit";
import { seal } from "@/lib/crypto/secretbox";

const PASSWORD = "correct horse battery staple";

describe.skipIf(!hasTestDb)("phase 1: accounts, sessions, settings", () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it("allows exactly one owner, enforced by the database", async () => {
    const ownerId = await createOwner({ email: "Owner@Example.com", name: "Owner", password: PASSWORD });
    await expect(createOwner({ email: "two@example.com", name: "Two", password: PASSWORD })).rejects.toMatchObject({ code: "owner_exists" });
    const other = await registerUser({ email: "x@example.com", name: "X", password: PASSWORD, consumeInvite: false });
    await expect(db.insert(userRoles).values({ userId: other.id, role: "owner" })).rejects.toThrow();
    const [row] = await db.select().from(users).where(eq(users.id, ownerId));
    expect(row.email).toBe("owner@example.com");
  });

  it("walks the setup steps from real state", async () => {
    let settings = await readSettingsFresh();
    expect((await resolveSetupStep(settings)).step).toBe("owner");
    const ownerId = await createOwner({ email: "o@example.com", name: "O", password: PASSWORD });
    expect((await resolveSetupStep(settings)).step).toBe("owner_2fa");
    const secret = await beginTotpEnrollment(ownerId);
    await confirmTotpEnrollment(ownerId, generateTotpCode(secret));
    expect((await resolveSetupStep(settings)).step).toBe("identity");
    settings = await updateSettings({ setupStep: "access" }, null);
    expect((await resolveSetupStep(settings)).step).toBe("access");
    settings = await updateSettings({ setupCompletedAt: new Date(), setupStep: "done" }, null);
    expect((await resolveSetupStep(settings)).step).toBe("done");
  });

  it("emails are case-insensitive and unique", async () => {
    await registerUser({ email: "Ada@Example.com", name: "Ada", password: PASSWORD, consumeInvite: false });
    await expect(registerUser({ email: "ada@example.com", name: "Ada", password: PASSWORD, consumeInvite: false })).rejects.toBeInstanceOf(AccountError);
    expect(await authenticatePassword("ADA@example.com", PASSWORD)).toBeTruthy();
    expect(await authenticatePassword("ada@example.com", "wrong password here")).toBeNull();
    expect(await authenticatePassword("nobody@example.com", PASSWORD)).toBeNull();
  });

  it("never lets concurrent signups exceed an invite's max uses", async () => {
    const owner = await createOwner({ email: "o@example.com", name: "O", password: PASSWORD });
    const { code } = await createInvite({ createdBy: owner, maxUses: 2, expiresAt: null });
    expect(await lookupInvite(code)).toMatchObject({ valid: true });
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, (_, i) => registerUser({ email: `u${i}@example.com`, name: "U", password: PASSWORD, inviteCode: code, consumeInvite: true })),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    expect(await lookupInvite(code)).toEqual({ valid: false, reason: "used_up" });
    expect(await lookupInvite("not-a-code")).toEqual({ valid: false, reason: "unknown" });
    const expired = await createInvite({ createdBy: owner, maxUses: 1, expiresAt: new Date(Date.now() - 1000) });
    expect(await lookupInvite(expired.code)).toEqual({ valid: false, reason: "expired" });
  });

  it("enrols TOTP, rejects replays and burns recovery codes", async () => {
    const { id } = await registerUser({ email: "t@example.com", name: "T", password: PASSWORD, consumeInvite: false });
    const secret = await beginTotpEnrollment(id);
    const t0 = Date.now();
    const codes = await confirmTotpEnrollment(id, generateTotpCode(secret, t0), t0);
    expect(codes).toHaveLength(10);
    // The enrolment code itself cannot be reused.
    expect(await verifySecondFactor(id, generateTotpCode(secret, t0), t0)).toEqual({ ok: false });
    const t1 = t0 + 30_000;
    expect(await verifySecondFactor(id, generateTotpCode(secret, t1), t1)).toEqual({ ok: true, method: "totp" });
    expect(await verifySecondFactor(id, generateTotpCode(secret, t1), t1)).toEqual({ ok: false });
    expect(await verifySecondFactor(id, codes[0].toUpperCase(), t1)).toEqual({ ok: true, method: "recovery" });
    expect(await verifySecondFactor(id, codes[0], t1)).toEqual({ ok: false });
    expect(await remainingRecoveryCodes(id)).toBe(9);
    await expect(beginTotpEnrollment(id)).rejects.toBeInstanceOf(AccountError);
    await expect(ensurePendingTotpSecret(id)).rejects.toBeInstanceOf(AccountError);
  });

  it("concurrent enrolment screens all get the same pending secret", async () => {
    const { id } = await registerUser({ email: "race@example.com", name: "R", password: PASSWORD, consumeInvite: false });
    const secrets = await Promise.all([ensurePendingTotpSecret(id), ensurePendingTotpSecret(id), ensurePendingTotpSecret(id)]);
    expect(new Set(secrets).size).toBe(1);
    const t0 = Date.now();
    expect(await confirmTotpEnrollment(id, generateTotpCode(secrets[0], t0), t0)).toHaveLength(10);
  });

  it("stores only token hashes and enforces session state", async () => {
    const { id } = await registerUser({ email: "s@example.com", name: "S", password: PASSWORD, consumeInvite: false });
    const { token } = await createSession(id, { ip: "1.2.3.4", userAgent: "test" });
    const stored = await db.select().from(sessions).where(eq(sessions.userId, id));
    expect(stored[0].id).not.toBe(token);
    const v = await validateSessionToken(token);
    expect(v?.user.email).toBe("s@example.com");
    expect(v && isMfaPending(v)).toBe(false);
    expect(await validateSessionToken("forged-token")).toBeNull();

    const second = await createSession(id, {});
    const keep = (await validateSessionToken(second.token))!.session.id;
    expect(await invalidateUserSessions(id, keep)).toBe(1);
    expect(await validateSessionToken(token)).toBeNull();
    expect(await validateSessionToken(second.token)).not.toBeNull();
    // Expired sessions are rejected (and removed).
    expect(await validateSessionToken(second.token, new Date(Date.now() + 31 * 24 * 3600 * 1000))).toBeNull();
    expect(await validateSessionToken(second.token)).toBeNull();
  });

  it("password reset tokens are single-use and sign out every session", async () => {
    const { id } = await registerUser({ email: "r@example.com", name: "R", password: PASSWORD, consumeInvite: false });
    const { token: sessionToken } = await createSession(id, {});
    const token = await createPasswordResetToken(id);
    expect(await peekPasswordResetToken(token)).toMatchObject({ userId: id });
    await resetPasswordWithToken(token, "a brand new passphrase");
    expect(await validateSessionToken(sessionToken)).toBeNull();
    expect(await authenticatePassword("r@example.com", "a brand new passphrase")).toBe(id);
    await expect(resetPasswordWithToken(token, "another new passphrase")).rejects.toMatchObject({ code: "token_invalid" });
    const expired = await createPasswordResetToken(id, Date.now() - 2 * 60 * 60 * 1000);
    expect(await peekPasswordResetToken(expired)).toBeNull();
  });

  it("bumps the settings version and audits changes without leaking secrets", async () => {
    const before = await readSettingsFresh();
    const after = await updateSettings(
      { accessMode: "public", turnstileSecret: seal("turnstile-secret-value", "turnstile") },
      { id: null, email: "cli", role: "owner" },
    );
    expect(after.version).toBe(before.version + 1);
    const [event] = await db.select().from(auditEvents).orderBy(sql`id desc`).limit(1);
    expect(event.action).toBe("settings.update");
    const diff = JSON.stringify(event.diff);
    expect(diff).toContain("public");
    expect(diff).not.toContain("turnstile-secret-value");
    expect(diff).not.toContain('"ct"');
  });

  it("audit events are append-only", async () => {
    await recordAudit({ actor: null, action: "test.event" });
    await expect(db.execute(sql`update audit_events set action = 'tampered'`)).rejects.toThrow();
    await expect(db.execute(sql`delete from audit_events`)).rejects.toThrow();
    await expect(db.execute(sql`truncate audit_events`)).rejects.toThrow();
    const rows = await db.select().from(auditEvents);
    expect(rows.map((r) => r.action)).toEqual(["test.event"]);
  });

  it("rate limits per window", async () => {
    const limits = { limit: 3, windowSeconds: 60 };
    const now = Date.now();
    const results = [];
    for (let i = 0; i < 4; i++) results.push(await rateLimit("test", "Key@Example.com", limits, now));
    expect(results.map((r) => r.ok)).toEqual([true, true, true, false]);
    expect((await rateLimit("test", "key@example.com", limits, now + 61_000)).ok).toBe(true);
  });
});
