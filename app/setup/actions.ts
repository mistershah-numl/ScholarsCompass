"use server";

import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { recordAudit } from "@/lib/audit";
import { setSessionCookie } from "@/lib/auth/cookies";
import { getCurrentSession, isMfaPending } from "@/lib/auth/current";
import { passwordProblems } from "@/lib/auth/password";
import { emailField, nameField, newPasswordField } from "@/lib/auth/schemas";
import { AccountError } from "@/lib/auth/service";
import { createSession } from "@/lib/auth/sessions";
import { ACCESS_MODES } from "@/lib/db/schema";
import { fail, ok, zodFieldErrors, type ActionResult } from "@/lib/forms/result";
import { LIMITS, rateLimit, retryMessage } from "@/lib/rate-limit";
import { getRequestMeta } from "@/lib/request";
import { readSettingsFresh, updateSettings } from "@/lib/settings";
import {
  checkSetupToken,
  createOwner,
  createSetupGrant,
  resolveSetupStep,
  SETUP_GRANT_COOKIE,
  SETUP_GRANT_TTL_MS,
  verifySetupGrant,
} from "@/lib/setup";
import { IdentityError, identitySchema, saveIdentity } from "@/lib/site/identity";
import { AI_FEATURES, DEFAULT_MAX_OUTPUT_TOKENS, DEFAULT_TIMEOUT_MS, isAiProvider, SEED_DEFAULT_MODELS } from "@/lib/ai/constants";
import { createKey, decryptKey, deleteKey, KeyError, listKeys, testStoredKey } from "@/lib/ai/keys";
import { saveModelConfig } from "@/lib/ai/models";
import { listProviderModels, type ProviderModel } from "@/lib/ai/provider-http";
import { addKeySchema, setupModelSchema, setupPolicySchema } from "@/lib/ai/schemas";
import { parseAiSettings } from "@/lib/ai/settings";

/** Every action re-derives the step from the database; nothing from the browser is trusted. */
async function setupState() {
  const settings = await readSettingsFresh();
  if (settings.setupCompletedAt) notFound();
  const { step, ownerId } = await resolveSetupStep(settings);
  return { settings, step, ownerId };
}

/** Owner session with the second factor passed: required for steps after enrolment. */
async function requireOwnerSession() {
  const current = await getCurrentSession();
  if (!current || current.user.role !== "owner" || isMfaPending(current) || !current.user.totpEnabled) {
    redirect("/login?next=/setup");
  }
  return current;
}

export async function submitSetupTokenAction(input: unknown): Promise<ActionResult> {
  const parsed = z.object({ token: z.string().trim().min(1, "Enter the setup token").max(500) }).safeParse(input);
  if (!parsed.success) return fail("Enter the setup token.", zodFieldErrors(parsed.error.issues));
  await setupState();
  const meta = await getRequestMeta();
  const limit = await rateLimit("setup-token", meta.ip ?? "unknown", LIMITS.setupToken);
  if (!limit.ok) return fail(retryMessage(limit));
  if (!checkSetupToken(parsed.data.token)) {
    await recordAudit({ actor: null, action: "setup.token_rejected", ...meta });
    return fail("That setup token is not correct. It is the SETUP_TOKEN value from your server environment.", {
      token: "Incorrect setup token",
    });
  }
  (await cookies()).set(SETUP_GRANT_COOKIE, createSetupGrant(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/setup",
    maxAge: SETUP_GRANT_TTL_MS / 1000,
  });
  await recordAudit({ actor: null, action: "setup.token_accepted", ...meta });
  return ok(undefined);
}

const ownerSchema = z.object({ name: nameField, email: emailField, password: newPasswordField });

export async function createOwnerAction(input: unknown): Promise<ActionResult> {
  const parsed = ownerSchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  const { step } = await setupState();
  if (step !== "owner") return fail("The owner account already exists.");
  if (!verifySetupGrant((await cookies()).get(SETUP_GRANT_COOKIE)?.value)) {
    return fail("Your setup session expired. Reload the page and enter the setup token again.");
  }
  const problem = passwordProblems(parsed.data.password, parsed.data.email);
  if (problem) return fail(problem, { password: problem });

  const meta = await getRequestMeta();
  try {
    const ownerId = await createOwner(parsed.data);
    const actor = { id: ownerId, email: parsed.data.email.toLowerCase(), role: "owner" };
    await recordAudit({ actor, action: "setup.owner_created", targetType: "user", targetId: ownerId, ...meta });
    await updateSettings({ setupStep: "owner_2fa" }, actor, meta, "setup.step");
    const { token, expiresAt } = await createSession(ownerId, meta);
    await setSessionCookie(token, expiresAt);
  } catch (error) {
    if (error instanceof AccountError) return fail(error.message);
    throw error;
  }
  return ok(undefined);
}

export async function saveIdentityAction(formData: FormData): Promise<ActionResult> {
  const { step } = await setupState();
  if (step === "owner" || step === "owner_2fa") return fail("Finish creating the owner account first.");
  const owner = await requireOwnerSession();
  const parsed = identitySchema.safeParse({
    siteName: formData.get("siteName"),
    supportEmail: formData.get("supportEmail") ?? "",
    defaultCurrency: formData.get("defaultCurrency"),
    removeLogo: formData.get("removeLogo") === "1",
  });
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  const logo = formData.get("logo");
  const meta = await getRequestMeta();
  const actor = { id: owner.user.id, email: owner.user.email, role: "owner" };
  try {
    await saveIdentity(parsed.data, logo instanceof File ? logo : null, actor, meta);
  } catch (error) {
    if (error instanceof IdentityError) return fail(error.message, { [error.field]: error.message });
    throw error;
  }
  await updateSettings({ setupStep: "access" }, actor, meta, "setup.step");
  return ok(undefined);
}

export async function saveAccessModeAction(input: unknown): Promise<ActionResult> {
  const parsed = z.object({ accessMode: z.enum(ACCESS_MODES) }).safeParse(input);
  if (!parsed.success) return fail("Choose an access mode.");
  await setupState();
  const owner = await requireOwnerSession();
  const actor = { id: owner.user.id, email: owner.user.email, role: "owner" };
  await updateSettings({ accessMode: parsed.data.accessMode, setupStep: "ai_keys" }, actor, await getRequestMeta(), "setup.access_mode");
  return ok(undefined);
}

const BACK_STEPS = ["identity", "access", "ai_keys", "ai_policy", "ai_models"] as const;
type BackStep = (typeof BACK_STEPS)[number];

export async function goToSetupStepAction(step: BackStep): Promise<void> {
  if (!(BACK_STEPS as readonly string[]).includes(step)) return;
  const state = await setupState();
  if (state.step === "owner" || state.step === "owner_2fa") return;
  const owner = await requireOwnerSession();
  await updateSettings({ setupStep: step }, { id: owner.user.id, email: owner.user.email, role: "owner" }, await getRequestMeta(), "setup.step");
}

// --- AI steps (BP §2.1 steps 4–6) --------------------------------------------

async function ownerActor() {
  const owner = await requireOwnerSession();
  return { id: owner.user.id, email: owner.user.email, role: "owner" };
}

/** Step 4: add a platform key. Can be repeated; the step is left with continueFromKeysAction. */
export async function addSetupKeyAction(input: unknown): Promise<ActionResult<{ tested: boolean; testMessage: string }>> {
  const parsed = addKeySchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  const { step } = await setupState();
  if (step !== "ai_keys") return fail("This step is already done. Reload the page.");
  const actor = await ownerActor();
  const limit = await rateLimit("keyTest", actor.id, LIMITS.keyTest);
  if (!limit.ok) return fail(retryMessage(limit));
  try {
    const key = await createKey({ owner: { type: "platform" }, provider: parsed.data.provider, label: parsed.data.label, secret: parsed.data.secret, createdBy: actor.id });
    await recordAudit({ actor, action: "key.created", targetType: "api_key", targetId: key.id, diff: { provider: key.provider, last4: key.last4, owner: "platform" }, ...(await getRequestMeta()) });
    const test = await testStoredKey(key.id);
    return ok({ tested: true, testMessage: test.ok ? test.detail : test.message }, test.ok ? "Key saved and working." : `Key saved, but the test failed: ${test.message}`);
  } catch (error) {
    if (error instanceof KeyError) return fail(error.message);
    throw error;
  }
}

export async function deleteSetupKeyAction(id: string): Promise<ActionResult> {
  if (!z.string().uuid().safeParse(id).success) return fail("Key not found.");
  const { step } = await setupState();
  if (step !== "ai_keys") return fail("This step is already done. Reload the page.");
  const actor = await ownerActor();
  try {
    const key = await deleteKey({ type: "platform" }, id);
    await recordAudit({ actor, action: "key.deleted", targetType: "api_key", targetId: id, diff: { provider: key.provider, last4: key.last4, owner: "platform" }, ...(await getRequestMeta()) });
  } catch (error) {
    if (error instanceof KeyError) return fail(error.message);
    throw error;
  }
  return ok(undefined);
}

export async function continueFromKeysAction(): Promise<ActionResult> {
  const { step } = await setupState();
  if (step !== "ai_keys") return ok(undefined);
  await updateSettings({ setupStep: "ai_policy" }, await ownerActor(), await getRequestMeta(), "setup.step");
  return ok(undefined);
}

/** Step 5: key policy and an optional monthly platform budget. */
export async function saveSetupPolicyAction(input: unknown): Promise<ActionResult> {
  const parsed = setupPolicySchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  const { settings, step } = await setupState();
  if (step !== "ai_policy") return fail("This step is already done. Reload the page.");
  const actor = await ownerActor();
  const current = parseAiSettings(settings.ai);
  await updateSettings(
    { ai: { ...current, defaultPolicy: parsed.data.defaultPolicy, platformMonthlyBudgetUsd: parsed.data.platformMonthlyBudgetUsd }, setupStep: "ai_models" },
    actor,
    await getRequestMeta(),
    "setup.ai_policy",
  );
  return ok(undefined);
}

/** Step 6: one model for every text feature (per-feature choices live in Admin → AI → Models). */
export async function saveSetupModelAction(input: unknown): Promise<ActionResult> {
  const parsed = setupModelSchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  const { step } = await setupState();
  if (step !== "ai_models") return fail("This step is already done. Reload the page.");
  const actor = await ownerActor();
  const { provider, model } = parsed.data;
  const isSeed = provider === "anthropic" && model === SEED_DEFAULT_MODELS.anthropic;
  if (!isSeed) {
    for (const feature of AI_FEATURES) {
      if (feature === "embedding") continue;
      await saveModelConfig(feature, { provider, model, temperature: null, maxOutputTokens: DEFAULT_MAX_OUTPUT_TOKENS, timeoutMs: DEFAULT_TIMEOUT_MS }, actor.id);
    }
    await recordAudit({ actor, action: "ai.model_config", targetType: "feature", targetId: "all_text", diff: { provider, model }, ...(await getRequestMeta()) });
  }
  await updateSettings({ setupStep: "health" }, actor, await getRequestMeta(), "setup.step");
  return ok(undefined);
}

/** Live model list during setup, using the owner's newly added platform key. */
export async function listSetupModelsAction(provider: string): Promise<ActionResult<{ models: ProviderModel[] }>> {
  const { step } = await setupState();
  if (step !== "ai_models" || !isAiProvider(provider)) return fail("Unavailable.");
  const actor = await ownerActor();
  const limit = await rateLimit("keyTest", actor.id, LIMITS.keyTest);
  if (!limit.ok) return fail(retryMessage(limit));
  const keys = (await listKeys({ type: "platform" })).filter((k) => k.provider === provider && k.status === "active");
  const key = keys.find((k) => k.isDefault) ?? keys[0];
  if (!key) return fail("Add a working key for this provider first.");
  try {
    return ok({ models: await listProviderModels(provider, await decryptKey(key.id)) });
  } catch (error) {
    return fail(`Could not load the model list: ${(error as Error).message}`);
  }
}

export async function finishSetupAction(): Promise<void> {
  const { step } = await setupState();
  if (step !== "health") redirect("/setup");
  const owner = await requireOwnerSession();
  const meta = await getRequestMeta();
  const actor = { id: owner.user.id, email: owner.user.email, role: "owner" };
  await updateSettings({ setupCompletedAt: new Date(), setupStep: "done" }, actor, meta, "setup.completed");
  (await cookies()).delete({ name: SETUP_GRANT_COOKIE, path: "/setup" });
  redirect("/dashboard");
}
