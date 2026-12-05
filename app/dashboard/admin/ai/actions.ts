"use server";

import { and, eq, isNotNull } from "drizzle-orm";
import { z } from "zod";
import { recordAudit } from "@/lib/audit";
import { auditActor, hasRecentMfa, requireAdmin, requireOwner } from "@/lib/auth/guards";
import { AI_PROVIDERS, isAiProvider, type AiProvider } from "@/lib/ai/constants";
import { createKey, decryptKey, deleteKey, getOwnedKey, KeyError, listKeys, setDefaultKey, testStoredKey, updateKey } from "@/lib/ai/keys";
import { deletePrice, saveModelConfig, upsertPrice } from "@/lib/ai/models";
import { listProviderModels, type ProviderModel } from "@/lib/ai/provider-http";
import { addKeySchema, byokModelsSchema, modelConfigSchema, policyFormSchema, priceSchema, updateKeySchema } from "@/lib/ai/schemas";
import { parseAiSettings } from "@/lib/ai/settings";
import { db } from "@/lib/db";
import { apiKeys } from "@/lib/db/schema";
import { fail, needsFreshMfa, ok, zodFieldErrors, type ActionResult } from "@/lib/forms/result";
import { notify } from "@/lib/notifications";
import { LIMITS, rateLimit, retryMessage } from "@/lib/rate-limit";
import { getRequestMeta } from "@/lib/request";
import { readSettingsFresh, updateSettings } from "@/lib/settings";

const PATH = "/dashboard/admin/ai";
const PLATFORM = { type: "platform" } as const;
const uuid = z.string().uuid();

function keyFailure(error: unknown): ActionResult<never> {
  if (error instanceof KeyError) return fail(error.message);
  throw error;
}

// --- Platform keys -----------------------------------------------------------

export async function addPlatformKeyAction(input: unknown): Promise<ActionResult<{ tested: boolean; testMessage: string }>> {
  const ctx = await requireAdmin({ next: `${PATH}/keys` });
  const parsed = addKeySchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  const limit = await rateLimit("keyTest", ctx.user.id, LIMITS.keyTest);
  if (!limit.ok) return fail(retryMessage(limit));
  try {
    const key = await createKey({ owner: PLATFORM, provider: parsed.data.provider, label: parsed.data.label, secret: parsed.data.secret, createdBy: ctx.user.id });
    await recordAudit({ actor: auditActor(ctx), action: "key.created", targetType: "api_key", targetId: key.id, diff: { provider: key.provider, last4: key.last4, owner: "platform" }, ...(await getRequestMeta()) });
    const test = await testStoredKey(key.id);
    return ok({ tested: true, testMessage: test.ok ? test.detail : test.message }, test.ok ? "Key saved and working." : `Key saved, but the test failed: ${test.message}`);
  } catch (error) {
    return keyFailure(error);
  }
}

export async function testPlatformKeyAction(id: string): Promise<ActionResult<{ message: string }>> {
  const ctx = await requireAdmin({ next: `${PATH}/keys` });
  if (!uuid.safeParse(id).success || !(await getOwnedKey(PLATFORM, id))) return fail("Key not found.");
  const limit = await rateLimit("keyTest", ctx.user.id, LIMITS.keyTest);
  if (!limit.ok) return fail(retryMessage(limit));
  const result = await testStoredKey(id);
  return ok({ message: result.ok ? result.detail : result.message });
}

export async function setDefaultPlatformKeyAction(id: string): Promise<ActionResult> {
  await requireAdmin({ next: `${PATH}/keys` });
  if (!uuid.safeParse(id).success) return fail("Key not found.");
  try {
    await setDefaultKey(PLATFORM, id);
    return ok(undefined);
  } catch (error) {
    return keyFailure(error);
  }
}

export async function updatePlatformKeyAction(id: string, input: unknown): Promise<ActionResult> {
  await requireAdmin({ next: `${PATH}/keys` });
  const parsed = updateKeySchema.pick({ label: true }).safeParse(input);
  if (!uuid.safeParse(id).success || !parsed.success) return fail("Check the form.");
  try {
    await updateKey(PLATFORM, id, { label: parsed.data.label });
    return ok(undefined);
  } catch (error) {
    return keyFailure(error);
  }
}

export async function deletePlatformKeyAction(id: string): Promise<ActionResult> {
  const ctx = await requireAdmin({ next: `${PATH}/keys` });
  if (!uuid.safeParse(id).success) return fail("Key not found.");
  try {
    const key = await deleteKey(PLATFORM, id);
    await recordAudit({ actor: auditActor(ctx), action: "key.deleted", targetType: "api_key", targetId: id, diff: { provider: key.provider, last4: key.last4, owner: "platform" }, ...(await getRequestMeta()) });
    return ok(undefined);
  } catch (error) {
    return keyFailure(error);
  }
}

// --- Policy and limits -------------------------------------------------------

export async function savePolicyAction(input: unknown): Promise<ActionResult> {
  const ctx = await requireAdmin({ next: `${PATH}/policy` });
  const parsed = policyFormSchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  const { featurePolicies, ...rest } = parsed.data;
  const current = parseAiSettings((await readSettingsFresh()).ai);
  const cleaned = Object.fromEntries(Object.entries(featurePolicies).filter(([, v]) => v && v !== "inherit"));
  // A new budget month starts fresh; re-arm the alert when the budget changes.
  const budgetChanged = current.platformMonthlyBudgetUsd !== rest.platformMonthlyBudgetUsd;
  await updateSettings(
    { ai: { ...current, ...rest, featurePolicies: cleaned, budgetAlertMonth: budgetChanged ? null : current.budgetAlertMonth } },
    auditActor(ctx),
    await getRequestMeta(),
    "ai.policy_update",
  );
  return ok(undefined, "AI policy saved. It applies to the next request.");
}

/** Owner only (BP §5.3): allow admins to reveal user API keys. */
export async function setKeyRevealAction(enabled: boolean): Promise<ActionResult> {
  const ctx = await requireOwner({ next: `${PATH}/policy` });
  if (!hasRecentMfa(ctx)) return needsFreshMfa();
  const current = parseAiSettings((await readSettingsFresh()).ai);
  if (current.allowAdminKeyReveal === enabled) return ok(undefined);
  await updateSettings({ ai: { ...current, allowAdminKeyReveal: enabled } }, auditActor(ctx), await getRequestMeta(), "ai.key_reveal_setting");
  if (enabled) {
    // Existing keys are flagged "visible to admin" until each user re-acknowledges.
    const affected = await db
      .update(apiKeys)
      .set({ visibilityAcknowledgedAt: null })
      .where(and(eq(apiKeys.ownerType, "user"), isNotNull(apiKeys.userId)))
      .returning({ userId: apiKeys.userId });
    for (const userId of new Set(affected.map((r) => r.userId!))) {
      await notify(userId, {
        kind: "key_visibility",
        title: "Administrators can now view stored API keys",
        body: "The platform administrator turned on key viewing. Every view is recorded in your key access history. Review or delete your keys if you are not comfortable with this.",
        link: "/dashboard/settings/api-keys",
      });
    }
  }
  return ok(undefined, enabled ? "Administrators can now reveal user keys. Users have been notified." : "Key reveal is off.");
}

// --- Models ------------------------------------------------------------------

export async function saveModelConfigAction(input: unknown): Promise<ActionResult> {
  const ctx = await requireAdmin({ next: `${PATH}/models` });
  const parsed = modelConfigSchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  const { feature, ...config } = parsed.data;
  if (feature === "embedding" && config.provider !== "openai" && config.provider !== "google") {
    return fail("Embeddings need an OpenAI or Google model.", { provider: "Choose OpenAI or Google" });
  }
  await saveModelConfig(feature, config, ctx.user.id);
  await recordAudit({ actor: auditActor(ctx), action: "ai.model_config", targetType: "feature", targetId: feature, diff: config, ...(await getRequestMeta()) });
  return ok(undefined, "Saved.");
}

export async function saveByokModelsAction(input: unknown): Promise<ActionResult> {
  const ctx = await requireAdmin({ next: `${PATH}/models` });
  const parsed = byokModelsSchema.safeParse(input);
  if (!parsed.success) return fail("Check the list of models.");
  const current = parseAiSettings((await readSettingsFresh()).ai);
  await updateSettings(
    { ai: { ...current, byokModels: { ...current.byokModels, [parsed.data.provider]: parsed.data.models } } },
    auditActor(ctx),
    await getRequestMeta(),
    "ai.byok_models",
  );
  return ok(undefined, "Saved.");
}

/** Live model list, fetched with the provider's default platform key. */
export async function listModelsAction(provider: string): Promise<ActionResult<{ models: ProviderModel[] }>> {
  const ctx = await requireAdmin({ next: `${PATH}/models` });
  if (!isAiProvider(provider)) return fail("Unknown provider.");
  const limit = await rateLimit("keyTest", ctx.user.id, LIMITS.keyTest);
  if (!limit.ok) return fail(retryMessage(limit));
  const keys = (await listKeys(PLATFORM)).filter((k) => k.provider === provider && k.status === "active");
  const key = keys.find((k) => k.isDefault) ?? keys[0];
  if (!key) return fail(`Add a working ${provider} platform key first; the model list comes from the provider.`);
  try {
    return ok({ models: await listProviderModels(provider as AiProvider, await decryptKey(key.id)) });
  } catch (error) {
    return fail(`Could not load the model list: ${(error as Error).message}`);
  }
}

// --- Prices ------------------------------------------------------------------

export async function savePriceAction(input: unknown): Promise<ActionResult> {
  const ctx = await requireAdmin({ next: `${PATH}/prices` });
  const parsed = priceSchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  await upsertPrice(parsed.data);
  await recordAudit({ actor: auditActor(ctx), action: "ai.price_update", targetType: "model", targetId: `${parsed.data.provider}/${parsed.data.model}`, diff: parsed.data, ...(await getRequestMeta()) });
  return ok(undefined, "Price saved.");
}

export async function deletePriceAction(provider: string, model: string): Promise<ActionResult> {
  const ctx = await requireAdmin({ next: `${PATH}/prices` });
  if (!(AI_PROVIDERS as readonly string[]).includes(provider) || typeof model !== "string" || model.length > 200) return fail("Unknown price.");
  await deletePrice(provider, model);
  await recordAudit({ actor: auditActor(ctx), action: "ai.price_delete", targetType: "model", targetId: `${provider}/${model}`, ...(await getRequestMeta()) });
  return ok(undefined);
}
