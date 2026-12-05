/**
 * Phase 2 integration tests: key storage, resolveClient policy, usage logging,
 * caps, budgets, auto-invalidation and master-key rotation. Provider calls are
 * replaced with AI SDK mock models; nothing leaves the machine.
 */
import { randomBytes } from "node:crypto";
import { APICallError } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { aiUsage, apiKeys, notifications } from "@/lib/db/schema";
import { hasTestDb, resetDatabase } from "@/tests/helpers/db";
import { registerUser } from "@/lib/auth/service";
import { createOwner } from "@/lib/setup";
import { readSettingsFresh, updateSettings } from "@/lib/settings";
import { setKeyRingForTests } from "@/lib/crypto/secretbox";
import { AiUnavailableError, resolveClient } from "@/lib/ai/client";
import { createKey, decryptKey, getOwnedKey, listKeys, updateKey } from "@/lib/ai/keys";
import { setModelFactoryForTests } from "@/lib/ai/providers";
import { rotateMasterKey } from "@/lib/ai/rotate";
import { parseAiSettings } from "@/lib/ai/settings";
import { saveModelConfig } from "@/lib/ai/models";

const PASSWORD = "correct horse battery staple";
const PLATFORM_SECRET = "sk-ant-platform-0000000000000000PLAT";
const USER_SECRET = "sk-ant-user-1111111111111111111USER";

/** Records which key each call used; can be told to fail with an HTTP status. */
let calls: string[] = [];
let failWith: number | null = null;
function useMockModels() {
  setModelFactoryForTests({
    language: (_provider, apiKey) =>
      new MockLanguageModelV4({
        doGenerate: async () => {
          calls.push(apiKey);
          if (failWith) {
            throw new APICallError({
              message: "denied",
              url: "https://example.invalid",
              requestBodyValues: {},
              statusCode: failWith,
              responseBody: JSON.stringify({ error: { message: "invalid x-api-key" } }),
              isRetryable: false,
            });
          }
          return {
            content: [{ type: "text", text: "hello" }],
            finishReason: { unified: "stop", raw: undefined },
            usage: {
              inputTokens: { total: 1_000, noCache: 1_000, cacheRead: undefined, cacheWrite: undefined },
              outputTokens: { total: 500, text: 500, reasoning: undefined },
            },
            warnings: [],
          };
        },
      }),
    embedding: () => {
      throw new Error("not used");
    },
  });
}

async function setAi(patch: Record<string, unknown>) {
  const current = parseAiSettings((await readSettingsFresh()).ai);
  await updateSettings({ ai: { ...current, ...patch } }, null);
}

describe.skipIf(!hasTestDb)("phase 2: AI keys and resolveClient", () => {
  let ownerId: string;
  let userId: string;

  beforeEach(async () => {
    await resetDatabase();
    calls = [];
    failWith = null;
    useMockModels();
    ownerId = await createOwner({ email: "owner@example.com", name: "Owner", password: PASSWORD });
    userId = (await registerUser({ email: "user@example.com", name: "User", password: PASSWORD, consumeInvite: false })).id;
  });
  afterEach(() => {
    setModelFactoryForTests(undefined);
    setKeyRingForTests(undefined);
  });

  it("stores only ciphertext, shows last4, and scopes keys to their owner", async () => {
    const key = await createKey({ owner: { type: "user", userId }, provider: "anthropic", label: "Mine", secret: USER_SECRET, createdBy: userId });
    const [row] = await db.select().from(apiKeys).where(eq(apiKeys.id, key.id));
    expect(row.ciphertext).not.toContain(USER_SECRET);
    expect(JSON.stringify(row)).not.toContain(USER_SECRET);
    expect(key.last4).toBe("USER");
    expect(key.isDefault).toBe(true);
    expect(JSON.stringify(await listKeys({ type: "user", userId }))).not.toContain("ciphertext");
    expect(await decryptKey(key.id)).toBe(USER_SECRET);
    // Another user cannot load it by guessing the id (IDOR).
    expect(await getOwnedKey({ type: "user", userId: ownerId }, key.id)).toBeNull();
    // Tampering with the row breaks decryption (the id is bound as additional data).
    await db.execute(sql`update api_keys set id = gen_random_uuid() where id = ${key.id}`);
    const [moved] = await db.select().from(apiKeys).where(eq(apiKeys.userId, userId));
    await expect(decryptKey(moved.id)).rejects.toThrow();
  });

  it("hybrid: platform key for users without one, their own key otherwise; usage is logged with cost", async () => {
    await createKey({ owner: { type: "platform" }, provider: "anthropic", label: "Platform", secret: PLATFORM_SECRET, createdBy: ownerId });
    const platformClient = await resolveClient(userId, "coach");
    expect(platformClient.keySource).toBe("platform");
    expect((await platformClient.generateText({ prompt: "hi" })).text).toBe("hello");
    expect(calls).toEqual([PLATFORM_SECRET]);

    await createKey({ owner: { type: "user", userId }, provider: "anthropic", label: "Mine", secret: USER_SECRET, createdBy: userId });
    const own = await resolveClient(userId, "coach");
    expect(own.keySource).toBe("user");
    await own.generateText({ prompt: "hi" });
    expect(calls).toEqual([PLATFORM_SECRET, USER_SECRET]);

    const usage = await db.select().from(aiUsage).orderBy(aiUsage.id);
    expect(usage.map((u) => u.keySource)).toEqual(["platform", "user"]);
    // claude-opus-5-5 seed price: $4 in / $20 out per 1M → 1000 in + 500 out = $0.014
    expect(usage[0]).toMatchObject({ tokensIn: 1000, tokensOut: 500, estCostUsd: 0.014, status: "ok", model: "claude-opus-5-5" });
  });

  it("BYOK-only blocks users without a key", async () => {
    await createKey({ owner: { type: "platform" }, provider: "anthropic", label: "Platform", secret: PLATFORM_SECRET, createdBy: ownerId });
    await setAi({ defaultPolicy: "byok" });
    await expect(resolveClient(userId, "coach")).rejects.toMatchObject({ reason: "byok_required" });
  });

  it("a rejected user key is marked invalid, the user is notified, and there is no silent fallback", async () => {
    await createKey({ owner: { type: "platform" }, provider: "anthropic", label: "Platform", secret: PLATFORM_SECRET, createdBy: ownerId });
    const key = await createKey({ owner: { type: "user", userId }, provider: "anthropic", label: "Mine", secret: USER_SECRET, createdBy: userId });
    failWith = 401;
    const client = await resolveClient(userId, "coach");
    await expect(client.generateText({ prompt: "hi" })).rejects.toBeInstanceOf(AiUnavailableError);
    expect(calls).toEqual([USER_SECRET]);
    const [row] = await db.select().from(apiKeys).where(eq(apiKeys.id, key.id));
    expect(row.status).toBe("invalid");
    const notes = await db.select().from(notifications).where(eq(notifications.userId, userId));
    expect(notes).toHaveLength(1);
    await expect(resolveClient(userId, "coach")).rejects.toMatchObject({ reason: "user_key_invalid" });

    // With fallback enabled, the platform key takes over.
    await setAi({ fallbackToPlatformOnUserKeyFailure: true });
    failWith = null;
    expect((await resolveClient(userId, "coach")).keySource).toBe("platform");
  });

  it("falls back to the platform key mid-request only when the owner allows it", async () => {
    await createKey({ owner: { type: "platform" }, provider: "anthropic", label: "Platform", secret: PLATFORM_SECRET, createdBy: ownerId });
    await createKey({ owner: { type: "user", userId }, provider: "anthropic", label: "Mine", secret: USER_SECRET, createdBy: userId });
    await setAi({ fallbackToPlatformOnUserKeyFailure: true });
    failWith = 401;
    const client = await resolveClient(userId, "coach");
    // The first (user) call fails; the fallback then also fails because failWith is global.
    await expect(client.generateText({ prompt: "hi" })).rejects.toBeInstanceOf(AiUnavailableError);
    expect(calls).toEqual([USER_SECRET, PLATFORM_SECRET]);
  });

  it("pauses a user key at its monthly cap", async () => {
    const key = await createKey({ owner: { type: "user", userId }, provider: "anthropic", label: "Mine", secret: USER_SECRET, createdBy: userId });
    await updateKey({ type: "user", userId }, key.id, { monthlyCapUsd: 0.01 });
    const client = await resolveClient(userId, "coach");
    await client.generateText({ prompt: "hi" }); // $0.014 ≥ $0.01
    await expect(resolveClient(userId, "coach")).rejects.toMatchObject({ reason: "user_key_capped" });
  });

  it("stops platform use at the monthly budget (admins alerted once) and at per-user daily limits", async () => {
    await createKey({ owner: { type: "platform" }, provider: "anthropic", label: "Platform", secret: PLATFORM_SECRET, createdBy: ownerId });
    await setAi({ perUserDailyRequests: 1 });
    await (await resolveClient(userId, "coach")).generateText({ prompt: "hi" });
    await expect(resolveClient(userId, "coach")).rejects.toMatchObject({ reason: "daily_limit_reached" });
    // The owner bypasses per-user limits by default.
    expect((await resolveClient(ownerId, "coach")).keySource).toBe("platform");

    await setAi({ perUserDailyRequests: null, platformMonthlyBudgetUsd: 0.01 });
    await expect(resolveClient(userId, "coach")).rejects.toMatchObject({ reason: "platform_budget_reached" });
    await expect(resolveClient(userId, "coach")).rejects.toMatchObject({ reason: "platform_budget_reached" });
    const alerts = await db.select().from(notifications).where(eq(notifications.kind, "budget_reached"));
    expect(alerts).toHaveLength(1);
    expect(alerts[0].userId).toBe(ownerId);
  });

  it("refuses to run an unpriced model while a budget is set, and blocks users the admin blocked", async () => {
    await createKey({ owner: { type: "platform" }, provider: "anthropic", label: "Platform", secret: PLATFORM_SECRET, createdBy: ownerId });
    await saveModelConfig("coach", { provider: "anthropic", model: "claude-unpriced", temperature: null, maxOutputTokens: 1000, timeoutMs: 30_000 }, ownerId);
    await setAi({ platformMonthlyBudgetUsd: 100 });
    await expect(resolveClient(userId, "coach")).rejects.toMatchObject({ reason: "price_missing" });
    await db.execute(sql`update users set ai_override = 'blocked' where id = ${userId}`);
    await expect(resolveClient(userId, "discovery")).rejects.toMatchObject({ reason: "ai_blocked" });
  });

  it("rotates the master key: every secret is re-sealed and still decrypts", async () => {
    const k1 = randomBytes(32);
    const k2 = randomBytes(32);
    setKeyRingForTests({ 1: k1 });
    const key = await createKey({ owner: { type: "user", userId }, provider: "openai", label: "Mine", secret: USER_SECRET, createdBy: userId });
    setKeyRingForTests({ 1: k1, 2: k2 });
    const report = await rotateMasterKey();
    expect(report.apiKeys).toBe(1);
    const [row] = await db.select().from(apiKeys).where(eq(apiKeys.id, key.id));
    expect(row.keyVersion).toBe(2);
    setKeyRingForTests({ 2: k2 }); // the old key is gone
    expect(await decryptKey(key.id)).toBe(USER_SECRET);
    expect((await rotateMasterKey()).apiKeys).toBe(0);
  });
});
