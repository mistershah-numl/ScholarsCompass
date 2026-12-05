import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { aiUsage, apiKeys } from "@/lib/db/schema";
import { open, seal } from "@/lib/crypto/secretbox";
import { notify, notifyAdmins } from "@/lib/notifications";
import { isAiProvider, PROVIDER_INFO, type KeyProvider, type KeySource, type KeyStatus } from "./constants";
import { startOfUtcMonth } from "./pricing";
import { testProviderKey, type KeyTestResult } from "./provider-http";

/**
 * Encrypted API key store (BP §4.2). Plaintext keys leave this module only
 * through `decryptKey` (used by lib/ai at call time) and `revealUserKey`
 * (the audited admin reveal). Everything else returns `KeyView`.
 */

export type KeyOwner = { type: "platform" } | { type: "user"; userId: string };

export type KeyView = {
  id: string;
  ownerType: KeySource;
  userId: string | null;
  provider: KeyProvider;
  label: string;
  last4: string;
  status: KeyStatus;
  statusMessage: string | null;
  isDefault: boolean;
  monthlyCapUsd: number | null;
  preferredModel: string | null;
  visibilityAcknowledgedAt: Date | null;
  lastTestedAt: Date | null;
  lastUsedAt: Date | null;
  createdAt: Date;
};

export class KeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "KeyError";
  }
}

const viewColumns = {
  id: apiKeys.id,
  ownerType: apiKeys.ownerType,
  userId: apiKeys.userId,
  provider: apiKeys.provider,
  label: apiKeys.label,
  last4: apiKeys.last4,
  status: apiKeys.status,
  statusMessage: apiKeys.statusMessage,
  isDefault: apiKeys.isDefault,
  monthlyCapUsd: apiKeys.monthlyCapUsd,
  preferredModel: apiKeys.preferredModel,
  visibilityAcknowledgedAt: apiKeys.visibilityAcknowledgedAt,
  lastTestedAt: apiKeys.lastTestedAt,
  lastUsedAt: apiKeys.lastUsedAt,
  createdAt: apiKeys.createdAt,
};

const keyContext = (id: string) => `api_key:${id}`;

function ownerFilter(owner: KeyOwner) {
  return owner.type === "platform"
    ? and(eq(apiKeys.ownerType, "platform"), isNull(apiKeys.userId))
    : and(eq(apiKeys.ownerType, "user"), eq(apiKeys.userId, owner.userId));
}

/** Basic shape check; the provider test is the real validation. */
export function normalizeSecret(secret: string): string {
  const value = secret.trim();
  if (value.length < 16 || value.length > 512) throw new KeyError("That does not look like an API key (expected 16 to 512 characters).");
  if (/\s/.test(value)) throw new KeyError("API keys cannot contain spaces or line breaks.");
  return value;
}

export async function createKey(input: {
  owner: KeyOwner;
  provider: KeyProvider;
  label: string;
  secret: string;
  createdBy: string | null;
  acknowledgedVisibility?: boolean;
}): Promise<KeyView> {
  const secret = normalizeSecret(input.secret);
  const id = randomUUID();
  const sealed = seal(secret, keyContext(id));
  return db.transaction(async (tx) => {
    const [existingDefault] = await tx
      .select({ id: apiKeys.id })
      .from(apiKeys)
      .where(and(ownerFilter(input.owner), eq(apiKeys.provider, input.provider), eq(apiKeys.isDefault, true)))
      .limit(1);
    const [row] = await tx
      .insert(apiKeys)
      .values({
        id,
        ownerType: input.owner.type,
        userId: input.owner.type === "user" ? input.owner.userId : null,
        provider: input.provider,
        label: input.label.trim() || PROVIDER_INFO[input.provider].label,
        ciphertext: sealed.ct,
        iv: sealed.iv,
        authTag: sealed.tag,
        keyVersion: sealed.v,
        last4: secret.slice(-4),
        isDefault: !existingDefault,
        visibilityAcknowledgedAt: input.acknowledgedVisibility ? new Date() : null,
        createdBy: input.createdBy,
      })
      .returning(viewColumns);
    return row as KeyView;
  });
}

export async function listKeys(owner: KeyOwner): Promise<KeyView[]> {
  const rows = await db.select(viewColumns).from(apiKeys).where(ownerFilter(owner)).orderBy(apiKeys.provider, desc(apiKeys.isDefault), apiKeys.createdAt);
  return rows as KeyView[];
}

/** Load one key, scoped to its owner (prevents IDOR). Null when not found or not owned. */
export async function getOwnedKey(owner: KeyOwner, id: string): Promise<KeyView | null> {
  const [row] = await db.select(viewColumns).from(apiKeys).where(and(eq(apiKeys.id, id), ownerFilter(owner))).limit(1);
  return (row as KeyView) ?? null;
}

/** Admin view of any key (no plaintext). */
export async function getKeyById(id: string): Promise<KeyView | null> {
  const [row] = await db.select(viewColumns).from(apiKeys).where(eq(apiKeys.id, id)).limit(1);
  return (row as KeyView) ?? null;
}

/** Decrypt a key for a provider call. Only lib/ai uses this. */
export async function decryptKey(id: string): Promise<string> {
  const [row] = await db
    .select({ ciphertext: apiKeys.ciphertext, iv: apiKeys.iv, authTag: apiKeys.authTag, keyVersion: apiKeys.keyVersion })
    .from(apiKeys)
    .where(eq(apiKeys.id, id))
    .limit(1);
  if (!row) throw new KeyError("This key no longer exists.");
  return open({ v: row.keyVersion, iv: row.iv, tag: row.authTag, ct: row.ciphertext }, keyContext(id));
}

/** Plaintext of a USER key for the audited admin reveal flow (caller enforces 2FA, reason and audit). */
export async function revealUserKey(id: string): Promise<{ key: KeyView; secret: string }> {
  const key = await getKeyById(id);
  if (!key || key.ownerType !== "user") throw new KeyError("Key not found.");
  return { key, secret: await decryptKey(id) };
}

export async function updateKey(
  owner: KeyOwner,
  id: string,
  patch: { label?: string; monthlyCapUsd?: number | null; preferredModel?: string | null; acknowledgeVisibility?: boolean },
): Promise<void> {
  const set: Partial<typeof apiKeys.$inferInsert> = { updatedAt: new Date() };
  if (patch.label !== undefined) set.label = patch.label.trim().slice(0, 80) || "API key";
  if (patch.monthlyCapUsd !== undefined) set.monthlyCapUsd = patch.monthlyCapUsd;
  if (patch.preferredModel !== undefined) set.preferredModel = patch.preferredModel;
  if (patch.acknowledgeVisibility) set.visibilityAcknowledgedAt = new Date();
  const updated = await db.update(apiKeys).set(set).where(and(eq(apiKeys.id, id), ownerFilter(owner))).returning({ id: apiKeys.id });
  if (!updated.length) throw new KeyError("Key not found.");
}

export async function setDefaultKey(owner: KeyOwner, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [key] = await tx.select({ provider: apiKeys.provider }).from(apiKeys).where(and(eq(apiKeys.id, id), ownerFilter(owner))).for("update");
    if (!key) throw new KeyError("Key not found.");
    await tx.update(apiKeys).set({ isDefault: false }).where(and(ownerFilter(owner), eq(apiKeys.provider, key.provider), ne(apiKeys.id, id)));
    await tx.update(apiKeys).set({ isDefault: true, updatedAt: new Date() }).where(eq(apiKeys.id, id));
  });
}

/** Hard delete: the ciphertext is gone. Another key of the same provider becomes default. */
export async function deleteKey(owner: KeyOwner, id: string): Promise<KeyView> {
  return db.transaction(async (tx) => {
    const [deleted] = await tx.delete(apiKeys).where(and(eq(apiKeys.id, id), ownerFilter(owner))).returning(viewColumns);
    if (!deleted) throw new KeyError("Key not found.");
    if (deleted.isDefault) {
      const [next] = await tx
        .select({ id: apiKeys.id })
        .from(apiKeys)
        .where(and(ownerFilter(owner), eq(apiKeys.provider, deleted.provider)))
        .orderBy(apiKeys.createdAt)
        .limit(1);
      if (next) await tx.update(apiKeys).set({ isDefault: true }).where(eq(apiKeys.id, next.id));
    }
    return deleted as KeyView;
  });
}

/** Admin action on any key: disable (revoked) or re-enable (active, retest recommended). */
export async function setKeyStatus(id: string, status: KeyStatus, message: string | null): Promise<void> {
  await db.update(apiKeys).set({ status, statusMessage: message, updatedAt: new Date() }).where(eq(apiKeys.id, id));
}

async function notifyKeyProblem(key: KeyView, status: KeyStatus, message: string): Promise<void> {
  const label = `${PROVIDER_INFO[key.provider].label} key "${key.label}" (••••${key.last4})`;
  const title = status === "invalid" ? `${label} was rejected` : `${label} is out of credit`;
  if (key.ownerType === "user" && key.userId) {
    await notify(key.userId, { kind: "key_problem", title, body: message, link: "/dashboard/settings/api-keys" });
  } else {
    await notifyAdmins({ kind: "key_problem", title: `Platform ${title}`, body: message, link: "/dashboard/admin/ai/keys" });
  }
}

/**
 * Record a provider failure for a key. 401/403 mark it invalid, out-of-credit
 * marks it quota_exceeded, and the key's owner is notified in-app once.
 */
export async function markKeyFailure(id: string, status: "invalid" | "quota_exceeded", message: string): Promise<void> {
  const [before] = await db.select(viewColumns).from(apiKeys).where(eq(apiKeys.id, id));
  if (!before || before.status === "revoked") return;
  await db.update(apiKeys).set({ status, statusMessage: message, updatedAt: new Date() }).where(eq(apiKeys.id, id));
  if (before.status !== status) await notifyKeyProblem(before as KeyView, status, message);
}

/** Run the provider test for a key and store the outcome. */
export async function testStoredKey(id: string, fetchImpl?: typeof fetch): Promise<KeyTestResult> {
  const key = await getKeyById(id);
  if (!key) throw new KeyError("Key not found.");
  const result = await testProviderKey(key.provider, await decryptKey(id), fetchImpl);
  const now = new Date();
  if (result.ok) {
    await db
      .update(apiKeys)
      .set({ status: key.status === "revoked" ? "revoked" : "active", statusMessage: null, lastTestedAt: now, updatedAt: now })
      .where(eq(apiKeys.id, id));
  } else if (result.status === "invalid" || result.status === "quota_exceeded") {
    await db.update(apiKeys).set({ lastTestedAt: now }).where(eq(apiKeys.id, id));
    await markKeyFailure(id, result.status, result.message);
  } else {
    await db.update(apiKeys).set({ lastTestedAt: now, statusMessage: result.message }).where(eq(apiKeys.id, id));
  }
  return result;
}

/** Estimated spend this UTC month per key. */
export async function monthSpendByKey(keyIds: string[], now = new Date()): Promise<Map<string, number>> {
  if (!keyIds.length) return new Map();
  const rows = await db
    .select({ keyId: aiUsage.keyId, spend: sql<string>`coalesce(sum(${aiUsage.estCostUsd}), 0)` })
    .from(aiUsage)
    .where(and(inArray(aiUsage.keyId, keyIds), sql`${aiUsage.createdAt} >= ${startOfUtcMonth(now)}`))
    .groupBy(aiUsage.keyId);
  return new Map(rows.map((r) => [r.keyId!, Number(r.spend)]));
}

/** Active AI keys (not search) for an owner, for the resolver. */
export async function activeAiKeys(owner: KeyOwner): Promise<KeyView[]> {
  const keys = await listKeys(owner);
  return keys.filter((k) => isAiProvider(k.provider));
}
