"use server";

import { z } from "zod";
import { recordAudit } from "@/lib/audit";
import { auditActor, requireUser } from "@/lib/auth/guards";
import { isAiProvider } from "@/lib/ai/constants";
import { createKey, deleteKey, getOwnedKey, KeyError, setDefaultKey, testStoredKey, updateKey, type KeyOwner } from "@/lib/ai/keys";
import { addKeySchema, updateKeySchema } from "@/lib/ai/schemas";
import { parseAiSettings } from "@/lib/ai/settings";
import { fail, ok, zodFieldErrors, type ActionResult } from "@/lib/forms/result";
import { LIMITS, rateLimit, retryMessage } from "@/lib/rate-limit";
import { getRequestMeta } from "@/lib/request";

const PATH = "/dashboard/settings/api-keys";
const uuid = z.string().uuid();

async function context() {
  const ctx = await requireUser({ next: PATH });
  const owner: KeyOwner = { type: "user", userId: ctx.user.id };
  return { ctx, owner, ai: parseAiSettings(ctx.settings.ai) };
}

function keyFailure(error: unknown): ActionResult<never> {
  if (error instanceof KeyError) return fail(error.message);
  throw error;
}

export async function addUserKeyAction(input: unknown): Promise<ActionResult<{ tested: boolean; testMessage: string }>> {
  const { ctx, owner, ai } = await context();
  const parsed = addKeySchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  if (ai.allowAdminKeyReveal && !parsed.data.acknowledge) {
    return fail("Tick the box to confirm you understand administrators can view stored keys.", { acknowledge: "Required" });
  }
  const limit = await rateLimit("keyTest", ctx.user.id, LIMITS.keyTest);
  if (!limit.ok) return fail(retryMessage(limit));
  try {
    const key = await createKey({
      owner,
      provider: parsed.data.provider,
      label: parsed.data.label,
      secret: parsed.data.secret,
      createdBy: ctx.user.id,
      acknowledgedVisibility: parsed.data.acknowledge,
    });
    await recordAudit({ actor: auditActor(ctx), action: "key.created", targetType: "api_key", targetId: key.id, diff: { provider: key.provider, last4: key.last4, owner: "user" }, ...(await getRequestMeta()) });
    const test = await testStoredKey(key.id);
    return ok(
      { tested: true, testMessage: test.ok ? test.detail : test.message },
      test.ok ? "Key saved and working." : `Key saved, but the test failed: ${test.message}`,
    );
  } catch (error) {
    return keyFailure(error);
  }
}

export async function testUserKeyAction(id: string): Promise<ActionResult<{ message: string }>> {
  const { ctx, owner } = await context();
  if (!uuid.safeParse(id).success || !(await getOwnedKey(owner, id))) return fail("Key not found.");
  const limit = await rateLimit("keyTest", ctx.user.id, LIMITS.keyTest);
  if (!limit.ok) return fail(retryMessage(limit));
  const result = await testStoredKey(id);
  return ok({ message: result.ok ? result.detail : result.message });
}

export async function setDefaultUserKeyAction(id: string): Promise<ActionResult> {
  const { owner } = await context();
  if (!uuid.safeParse(id).success) return fail("Key not found.");
  try {
    await setDefaultKey(owner, id);
    return ok(undefined);
  } catch (error) {
    return keyFailure(error);
  }
}

export async function updateUserKeyAction(id: string, input: unknown): Promise<ActionResult> {
  const { owner, ai } = await context();
  if (!uuid.safeParse(id).success) return fail("Key not found.");
  const parsed = updateKeySchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the form.");
  const key = await getOwnedKey(owner, id);
  if (!key) return fail("Key not found.");
  let preferredModel = parsed.data.preferredModel;
  if (preferredModel) {
    const approved = isAiProvider(key.provider) ? (ai.byokModels[key.provider] ?? []) : [];
    if (!approved.includes(preferredModel)) return fail("That model is not on the administrator's approved list.");
  } else if (preferredModel === "") preferredModel = null;
  try {
    await updateKey(owner, id, { label: parsed.data.label, monthlyCapUsd: parsed.data.monthlyCapUsd, preferredModel });
    return ok(undefined);
  } catch (error) {
    return keyFailure(error);
  }
}

export async function acknowledgeUserKeyAction(id: string): Promise<ActionResult> {
  const { owner } = await context();
  if (!uuid.safeParse(id).success) return fail("Key not found.");
  try {
    await updateKey(owner, id, { acknowledgeVisibility: true });
    return ok(undefined);
  } catch (error) {
    return keyFailure(error);
  }
}

export async function deleteUserKeyAction(id: string): Promise<ActionResult> {
  const { ctx, owner } = await context();
  if (!uuid.safeParse(id).success) return fail("Key not found.");
  try {
    const key = await deleteKey(owner, id);
    await recordAudit({ actor: auditActor(ctx), action: "key.deleted", targetType: "api_key", targetId: id, diff: { provider: key.provider, last4: key.last4, owner: "user" }, ...(await getRequestMeta()) });
    return ok(undefined);
  } catch (error) {
    return keyFailure(error);
  }
}
