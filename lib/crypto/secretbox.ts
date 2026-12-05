import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { getEnv, parsePreviousKeys } from "@/lib/env";
import type { SealedValue } from "@/lib/db/schema/types";

/**
 * AES-256-GCM sealing for secrets stored in the database (TOTP secrets,
 * OAuth/email/Turnstile secrets, and in Phase 2 API keys).
 *
 * The master key comes from KEY_ENCRYPTION_SECRET. Every value records the key
 * version it was sealed with so `keys:rotate-master` can re-seal under a new key.
 */
type KeyRing = Record<number, Buffer>;

let keyRingOverride: KeyRing | undefined;

function keyRing(): KeyRing {
  if (keyRingOverride) return keyRingOverride;
  const env = getEnv();
  const ring: KeyRing = {};
  for (const [version, key] of parsePreviousKeys(env.KEY_ENCRYPTION_PREVIOUS) ?? []) ring[version] = key;
  ring[env.KEY_ENCRYPTION_KEY_VERSION] = Buffer.from(env.KEY_ENCRYPTION_SECRET, "base64");
  return ring;
}

/** The key version new values are sealed with. */
export function currentKeyVersion(): number {
  return currentVersion(keyRing());
}

/** Re-seal a value under the current key if it uses an older one. Returns null when already current. */
export function resealIfStale(sealed: SealedValue, context: string): SealedValue | null {
  if (sealed.v === currentKeyVersion()) return null;
  return seal(open(sealed, context), context);
}

/** Test hook: replace the key ring (e.g. to simulate rotation). */
export function setKeyRingForTests(ring: KeyRing | undefined): void {
  keyRingOverride = ring;
}

function currentVersion(ring: KeyRing): number {
  return Math.max(...Object.keys(ring).map(Number));
}

/** Seal plaintext. `context` is bound as GCM additional data (e.g. "totp:<userId>"). */
export function seal(plaintext: string, context: string): SealedValue {
  const ring = keyRing();
  const v = currentVersion(ring);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", ring[v], iv);
  cipher.setAAD(Buffer.from(context, "utf8"));
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return { v, iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), ct: ct.toString("base64") };
}

export function open(sealed: SealedValue, context: string): string {
  const key = keyRing()[sealed.v];
  if (!key) throw new Error(`No decryption key for key version ${sealed.v}`);
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(sealed.iv, "base64"));
  decipher.setAAD(Buffer.from(context, "utf8"));
  decipher.setAuthTag(Buffer.from(sealed.tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(sealed.ct, "base64")), decipher.final()]).toString("utf8");
}

/** Text-column helpers (sealed value serialised as JSON). */
export const sealToText = (plaintext: string, context: string) => JSON.stringify(seal(plaintext, context));
export const openFromText = (text: string, context: string) => open(JSON.parse(text) as SealedValue, context);

export function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

/** HMAC-SHA256 keyed by AUTH_SECRET, for signed short-lived cookies. */
export function sign(value: string): string {
  return createHmac("sha256", getEnv().AUTH_SECRET).update(value, "utf8").digest("base64url");
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}
