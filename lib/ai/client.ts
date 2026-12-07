import { randomUUID } from "node:crypto";
import { APICallError, embedMany, generateText, isStepCount, Output, RetryError, streamText, tool, type ModelMessage, type ToolSet } from "ai";
import { eq } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/lib/db";
import { userRoles, users } from "@/lib/db/schema";
import { logger } from "@/lib/logger";
import { readSettingsFresh, updateSettings } from "@/lib/settings";
import { notifyAdmins } from "@/lib/notifications";
import { providersForFeature, SEED_DEFAULT_MODELS, type AiFeature, type AiProvider, type KeySource, type UserAiOverride } from "./constants";
import { decryptKey, listKeys, markKeyFailure, monthSpendByKey, type KeyView } from "./keys";
import { getModelConfig, getPrice, type ModelConfig } from "./models";
import { blockMessage, decideKeySource, type BlockReason, type PlatformState, type UserKeyState } from "./policy";
import { estimateCostUsd, monthKey } from "./pricing";
import { classifyFailure } from "./provider-http";
import { modelFactory } from "./providers";
import { parseAiSettings, policyForFeature, type AiSettings } from "./settings";
import { platformMonthSpend, recordUsage, userDailyPlatformUsage } from "./usage";

/**
 * resolveClient (BP §4.1): the single entry point for every AI call. It applies
 * the key policy, caps, budgets and per-user limits, then returns a client whose
 * calls are logged to ai_usage and that marks keys invalid on 401/403.
 */

export type AiUnavailableReason = BlockReason | "not_configured" | "price_missing" | "provider_error";

export class AiUnavailableError extends Error {
  constructor(
    readonly reason: AiUnavailableReason,
    /** Safe to show to the user. */
    readonly userMessage: string,
  ) {
    super(userMessage);
    this.name = "AiUnavailableError";
  }
}

export type TextInput = { system?: string; prompt: string } | { system?: string; messages: ModelMessage[] };

export type TextResult = { text: string; tokensIn: number; tokensOut: number; requestId: string };

/** A tool the model may call in a chat. Defined outside lib/ai without importing the AI SDK. */
export type ChatTool = { description: string; inputSchema: z.ZodType; execute: (input: unknown) => Promise<unknown> };

export type ChatStreamEvent =
  | { type: "text"; text: string }
  | { type: "tool-call"; id: string; name: string; input: unknown }
  | { type: "tool-result"; id: string; name: string; output: unknown };

export type ChatStreamInput = { system: string; messages: ModelMessage[]; tools?: Record<string, ChatTool>; maxSteps?: number; abortSignal?: AbortSignal };
export type ChatStreamResult = { text: string; tokensIn: number; tokensOut: number; aborted: boolean; requestId: string };

export interface ResolvedAIClient {
  provider: AiProvider;
  model: string;
  keySource: KeySource;
  keyId: string;
  feature: AiFeature;
  generateText(input: TextInput): Promise<TextResult>;
  generateObject<S extends z.ZodType>(schema: S, input: TextInput): Promise<{ object: z.infer<S>; requestId: string }>;
  embed(values: string[]): Promise<{ embeddings: number[][]; requestId: string }>;
  /** One text answer about a file (OCR, SPEC §J.2): the file goes to a multimodal model as an attachment. */
  generateTextFromFile(input: { system?: string; prompt: string; file: { data: Uint8Array; mediaType: string } }): Promise<TextResult>;
  /** Streamed chat with tools (SPEC §H). Events are delivered as they arrive; usage is recorded at the end, also on Stop. */
  streamChat(input: ChatStreamInput, onEvent: (event: ChatStreamEvent) => void | Promise<void>): Promise<ChatStreamResult>;
}

type Candidate = { key: KeyView; model: string };

type Context = {
  userId: string | null;
  isElevated: boolean;
  override: UserAiOverride;
  ai: AiSettings;
  config: ModelConfig | null;
  feature: AiFeature;
};

async function loadUser(userId: string): Promise<{ override: UserAiOverride; isElevated: boolean; active: boolean }> {
  const [row] = await db
    .select({ override: users.aiOverride, status: users.status, role: userRoles.role })
    .from(users)
    .leftJoin(userRoles, eq(userRoles.userId, users.id))
    .where(eq(users.id, userId))
    .limit(1);
  if (!row) throw new AiUnavailableError("ai_blocked", "Your account could not be found.");
  return { override: row.override, isElevated: row.role !== null, active: row.status === "active" };
}

/** Which model a user's key would run for this feature, or null if none is approved. */
function modelForUserKey(key: KeyView, ctx: Context): string | null {
  const provider = key.provider as AiProvider;
  const approved = ctx.ai.byokModels[provider] ?? [];
  const preferred = key.preferredModel && approved.includes(key.preferredModel) ? key.preferredModel : null;
  if (ctx.config && provider === ctx.config.provider) return preferred ?? ctx.config.model;
  if (ctx.feature === "embedding") return preferred;
  return preferred ?? approved[0] ?? SEED_DEFAULT_MODELS[provider] ?? null;
}

/** Best user key for the feature and its state. */
async function userKeyFor(ctx: Context): Promise<{ state: UserKeyState; candidate: Candidate | null }> {
  if (!ctx.userId) return { state: "none", candidate: null };
  const supported = providersForFeature(ctx.feature) as readonly string[];
  const keys = (await listKeys({ type: "user", userId: ctx.userId })).filter((k) => supported.includes(k.provider));
  if (!keys.length) return { state: "none", candidate: null };
  const preferredProvider = ctx.config?.provider;
  keys.sort(
    (a, b) =>
      Number(b.provider === preferredProvider) - Number(a.provider === preferredProvider) ||
      Number(b.isDefault) - Number(a.isDefault) ||
      (b.lastUsedAt?.getTime() ?? 0) - (a.lastUsedAt?.getTime() ?? 0),
  );
  const spend = await monthSpendByKey(keys.filter((k) => k.monthlyCapUsd !== null).map((k) => k.id));
  let sawCapped = false;
  let sawBroken = false;
  for (const key of keys) {
    const model = modelForUserKey(key, ctx);
    if (!model) continue;
    if (key.status !== "active") {
      sawBroken = true;
      continue;
    }
    if (key.monthlyCapUsd !== null && (spend.get(key.id) ?? 0) >= key.monthlyCapUsd) {
      sawCapped = true;
      continue;
    }
    return { state: "ok", candidate: { key, model } };
  }
  return { state: sawCapped ? "capped" : sawBroken ? "invalid" : "none", candidate: null };
}

async function platformFor(ctx: Context): Promise<{ state: PlatformState; candidate: Candidate | null }> {
  if (!ctx.config) return { state: { available: false }, candidate: null };
  const provider = ctx.config.provider;
  const keys = (await listKeys({ type: "platform" })).filter((k) => k.provider === provider && k.status === "active");
  const key = keys.find((k) => k.isDefault) ?? keys[0];
  if (!key) return { state: { available: false }, candidate: null };
  const candidate = { key, model: ctx.config.model };

  if (ctx.ai.platformMonthlyBudgetUsd !== null) {
    const spent = await platformMonthSpend();
    if (spent >= ctx.ai.platformMonthlyBudgetUsd) {
      await raiseBudgetAlert(ctx.ai, spent);
      return { state: { available: true, limit: "budget_reached" }, candidate };
    }
  }
  const limitsApply = ctx.userId !== null && !(ctx.isElevated && ctx.ai.elevatedBypassLimits);
  if (limitsApply && (ctx.ai.perUserDailyBudgetUsd !== null || ctx.ai.perUserDailyRequests !== null)) {
    const today = await userDailyPlatformUsage(ctx.userId!);
    if (
      (ctx.ai.perUserDailyBudgetUsd !== null && today.spend >= ctx.ai.perUserDailyBudgetUsd) ||
      (ctx.ai.perUserDailyRequests !== null && today.requests >= ctx.ai.perUserDailyRequests)
    ) {
      return { state: { available: true, limit: "daily_limit_reached" }, candidate };
    }
  }
  return { state: { available: true, limit: "ok" }, candidate };
}

/** Notify admins once per month when the platform budget is reached. */
async function raiseBudgetAlert(ai: AiSettings, spent: number): Promise<void> {
  const month = monthKey();
  if (ai.budgetAlertMonth === month) return;
  try {
    const settings = await readSettingsFresh();
    const current = parseAiSettings(settings.ai);
    if (current.budgetAlertMonth === month) return;
    await updateSettings({ ai: { ...current, budgetAlertMonth: month } }, null, {}, "ai.budget_alert");
    await notifyAdmins({
      kind: "budget_reached",
      title: "Platform AI budget reached",
      body: `Estimated platform-key spend this month is $${spent.toFixed(2)}, at or above the budget of $${ai.platformMonthlyBudgetUsd?.toFixed(2)}. Platform-key AI features are paused for normal users until you raise the budget or the month ends.`,
      link: "/dashboard/admin/ai/policy",
    });
  } catch (error) {
    logger.error({ err: error }, "failed to raise AI budget alert");
  }
}

/** A cap or budget cannot be enforced for a model without a price. */
async function assertPriceKnown(ctx: Context, source: KeySource, candidate: Candidate): Promise<void> {
  const capped =
    source === "user"
      ? candidate.key.monthlyCapUsd !== null
      : ctx.ai.platformMonthlyBudgetUsd !== null || ctx.ai.perUserDailyBudgetUsd !== null;
  if (!capped || (await getPrice(candidate.key.provider, candidate.model))) return;
  throw new AiUnavailableError(
    "price_missing",
    source === "user"
      ? `Your spend cap can't be enforced for ${candidate.model} because no price is set for it. Ask the administrator to add one, or remove the cap on this key.`
      : ctx.isElevated
        ? `Spending limits can't be enforced for ${candidate.model} because it has no price. Add one in Admin → AI → Prices.`
        : "AI is not available right now: the administrator needs to finish the pricing setup.",
  );
}

export async function resolveClient(
  userId: string | null,
  feature: AiFeature,
  options: { forcePlatform?: boolean } = {},
): Promise<ResolvedAIClient> {
  const settings = await readSettingsFresh();
  const ai = parseAiSettings(settings.ai);
  const user = userId ? await loadUser(userId) : { override: "force_platform" as const, isElevated: true, active: true };
  if (!user.active) throw new AiUnavailableError("ai_blocked", "Your account is not active.");
  const ctx: Context = {
    userId,
    isElevated: user.isElevated,
    override: options.forcePlatform ? "force_platform" : user.override,
    ai,
    config: await getModelConfig(feature),
    feature,
  };

  const [own, platform] = await Promise.all([userKeyFor(ctx), platformFor(ctx)]);
  const decision = decideKeySource({
    policy: policyForFeature(ai, feature),
    override: ctx.override,
    userKey: own.state,
    platform: platform.state,
    fallbackAllowed: ai.fallbackToPlatformOnUserKeyFailure,
  });
  if (!decision.ok) {
    if (decision.reason === "no_platform_key" && !ctx.config) {
      throw new AiUnavailableError(
        "not_configured",
        ctx.isElevated
          ? `No model is chosen for "${feature}". Pick one in Admin → AI → Models.`
          : "This AI feature has not been set up by the administrator yet.",
      );
    }
    throw new AiUnavailableError(decision.reason, blockMessage(decision.reason, ctx.isElevated));
  }
  const candidate = decision.source === "user" ? own.candidate! : platform.candidate!;
  await assertPriceKnown(ctx, decision.source, candidate);
  return buildClient(ctx, decision.source, candidate, decision.fallback === "platform");
}

function usageTokens(usage: { inputTokens?: number; outputTokens?: number } | undefined) {
  return { tokensIn: usage?.inputTokens ?? 0, tokensOut: usage?.outputTokens ?? 0 };
}

/** Status code and safe message from an AI SDK error. */
function describeError(error: unknown): { statusCode: number | null; code: string; message: string } {
  const inner = RetryError.isInstance(error) ? error.lastError : error;
  if (APICallError.isInstance(inner)) {
    const status = inner.statusCode ?? null;
    const failure = status ? classifyFailure(status, (inner.responseBody ?? inner.message).slice(0, 400)) : null;
    return { statusCode: status, code: status ? `http_${status}` : "api_error", message: failure?.message ?? "The AI provider returned an error." };
  }
  const name = (inner as { name?: string })?.name ?? "Error";
  if (name === "TimeoutError" || name === "AbortError") return { statusCode: null, code: "timeout", message: "The AI provider took too long to answer." };
  return { statusCode: null, code: name, message: "The AI request failed." };
}

function buildClient(ctx: Context, source: KeySource, candidate: Candidate, canFallback: boolean): ResolvedAIClient {
  const provider = candidate.key.provider as AiProvider;
  const settings = {
    maxOutputTokens: ctx.config?.maxOutputTokens,
    timeout: ctx.config?.timeoutMs,
    ...(ctx.config?.temperature != null && source === "platform" ? { temperature: ctx.config.temperature } : {}),
    maxRetries: 1,
  };

  async function run<T extends { tokensIn: number; tokensOut: number }>(
    describeInput: () => unknown,
    call: (apiKey: string) => Promise<T & { responseForLog: unknown }>,
    fallback: (client: ResolvedAIClient) => Promise<T>,
  ): Promise<T & { requestId: string }> {
    const requestId = randomUUID();
    const started = Date.now();
    const base = {
      requestId,
      userId: ctx.userId,
      feature: ctx.feature,
      provider,
      model: candidate.model,
      keySource: source,
      keyId: candidate.key.id,
    };
    try {
      const { responseForLog, ...result } = await call(await decryptKey(candidate.key.id));
      const price = await getPrice(provider, candidate.model);
      await recordUsage(
        { ...base, ...usageTokens({ inputTokens: result.tokensIn, outputTokens: result.tokensOut }), estCostUsd: estimateCostUsd(result.tokensIn, result.tokensOut, price), latencyMs: Date.now() - started, status: "ok" },
        ctx.ai.storePromptBodies ? { prompt: describeInput(), response: responseForLog } : undefined,
      );
      return { ...(result as unknown as T), requestId };
    } catch (error) {
      const info = describeError(error);
      await recordUsage({ ...base, tokensIn: 0, tokensOut: 0, estCostUsd: null, latencyMs: Date.now() - started, status: "error", errorCode: info.code, errorMessage: info.message });
      if (info.statusCode === 401 || info.statusCode === 403) await markKeyFailure(candidate.key.id, "invalid", info.message);
      else if (info.statusCode === 402 || (info.statusCode === 429 && /credit|quota|billing|balance/i.test(info.message))) {
        await markKeyFailure(candidate.key.id, "quota_exceeded", info.message);
      }
      if (source === "user" && canFallback) {
        const platformClient = await resolveClient(ctx.userId, ctx.feature, { forcePlatform: true });
        const result = await fallback(platformClient);
        return { ...result, requestId: (result as unknown as { requestId: string }).requestId };
      }
      throw new AiUnavailableError(
        "provider_error",
        source === "user"
          ? `Your ${provider} key could not complete this request: ${info.message}`
          : ctx.isElevated
            ? `The platform ${provider} key failed: ${info.message}`
            : "The AI provider could not complete this request. Please try again later.",
      );
    }
  }

  async function streamChat(input: ChatStreamInput, onEvent: (event: ChatStreamEvent) => void | Promise<void>): Promise<ChatStreamResult> {
    const requestId = randomUUID();
    const started = Date.now();
    const base = { requestId, userId: ctx.userId, feature: ctx.feature, provider, model: candidate.model, keySource: source, keyId: candidate.key.id };
    const tools: ToolSet = {};
    for (const [name, t] of Object.entries(input.tools ?? {})) tools[name] = tool({ description: t.description, inputSchema: t.inputSchema as z.ZodType<Record<string, unknown>>, execute: (args: unknown) => t.execute(args) });
    let text = "";
    let aborted = false;
    let failure: unknown = null;
    let usage: { inputTokens?: number; outputTokens?: number } | undefined;
    try {
      const result = streamText({
        model: modelFactory().language(provider, await decryptKey(candidate.key.id), candidate.model),
        ...settings,
        system: input.system,
        messages: input.messages,
        ...(Object.keys(tools).length ? { tools, stopWhen: isStepCount(input.maxSteps ?? 4) } : {}),
        abortSignal: input.abortSignal,
        onEnd: (e) => {
          usage = e.usage;
        },
      });
      for await (const part of result.stream) {
        if (part.type === "text-delta") {
          text += part.text;
          await onEvent({ type: "text", text: part.text });
        } else if (part.type === "tool-call") await onEvent({ type: "tool-call", id: part.toolCallId, name: part.toolName, input: part.input });
        else if (part.type === "tool-result") await onEvent({ type: "tool-result", id: part.toolCallId, name: part.toolName, output: part.output });
        else if (part.type === "abort") aborted = true;
        else if (part.type === "error") failure = part.error;
      }
    } catch (error) {
      if (input.abortSignal?.aborted) aborted = true;
      else failure = error;
    }
    const tokens = usageTokens(usage);
    if (failure && !aborted) {
      const info = describeError(failure);
      await recordUsage({ ...base, ...tokens, estCostUsd: null, latencyMs: Date.now() - started, status: "error", errorCode: info.code, errorMessage: info.message });
      if (info.statusCode === 401 || info.statusCode === 403) await markKeyFailure(candidate.key.id, "invalid", info.message);
      throw new AiUnavailableError(
        "provider_error",
        source === "user" ? `Your ${provider} key could not complete this request: ${info.message}` : ctx.isElevated ? `The platform ${provider} key failed: ${info.message}` : "The AI provider could not complete this request. Please try again later.",
      );
    }
    const price = await getPrice(provider, candidate.model);
    await recordUsage(
      { ...base, ...tokens, estCostUsd: estimateCostUsd(tokens.tokensIn, tokens.tokensOut, price), latencyMs: Date.now() - started, status: "ok" },
      ctx.ai.storePromptBodies ? { prompt: { system: input.system, messages: input.messages }, response: { text, aborted } } : undefined,
    );
    return { text, ...tokens, aborted, requestId };
  }

  const client: ResolvedAIClient = {
    streamChat,
    async generateTextFromFile(input) {
      const messages: ModelMessage[] = [
        {
          role: "user",
          content: [
            { type: "text", text: input.prompt },
            input.file.mediaType.startsWith("image/")
              ? { type: "image", image: input.file.data, mediaType: input.file.mediaType }
              : { type: "file", data: input.file.data, mediaType: input.file.mediaType },
          ],
        },
      ];
      // Logged without the file bytes.
      return run<{ text: string; tokensIn: number; tokensOut: number }>(
        () => ({ system: input.system, prompt: input.prompt, file: { mediaType: input.file.mediaType, bytes: input.file.data.byteLength } }),
        async (apiKey) => {
          const result = await generateText({ model: modelFactory().language(provider, apiKey, candidate.model), ...settings, system: input.system, messages });
          return { text: result.text, ...usageTokens(result.usage), responseForLog: { text: result.text } };
        },
        (other) => other.generateTextFromFile(input),
      );
    },
    provider,
    model: candidate.model,
    keySource: source,
    keyId: candidate.key.id,
    feature: ctx.feature,

    async generateText(input) {
      return run<{ text: string; tokensIn: number; tokensOut: number }>(
        () => input,
        async (apiKey) => {
          const result = await generateText({ model: modelFactory().language(provider, apiKey, candidate.model), ...settings, ...input });
          return { text: result.text, ...usageTokens(result.usage), responseForLog: { text: result.text } };
        },
        (other) => other.generateText(input),
      );
    },

    async generateObject(schema, input) {
      return run<{ object: z.infer<typeof schema>; tokensIn: number; tokensOut: number }>(
        () => input,
        async (apiKey) => {
          const result = await generateText({
            model: modelFactory().language(provider, apiKey, candidate.model),
            ...settings,
            ...input,
            output: Output.object({ schema }),
          });
          return { object: result.output as z.infer<typeof schema>, ...usageTokens(result.usage), responseForLog: { object: result.output } };
        },
        (other) => other.generateObject(schema, input).then((r) => ({ ...r, tokensIn: 0, tokensOut: 0 })),
      );
    },

    async embed(values) {
      return run<{ embeddings: number[][]; tokensIn: number; tokensOut: number }>(
        () => ({ values: values.length }),
        async (apiKey) => {
          const result = await embedMany({
            model: modelFactory().embedding(provider, apiKey, candidate.model),
            values,
            maxRetries: 1,
            abortSignal: AbortSignal.timeout(ctx.config?.timeoutMs ?? 60_000),
          });
          return { embeddings: result.embeddings, tokensIn: result.usage?.tokens ?? 0, tokensOut: 0, responseForLog: { count: result.embeddings.length } };
        },
        (other) => other.embed(values).then((r) => ({ ...r, tokensIn: 0, tokensOut: 0 })),
      );
    },
  };
  return client;
}
