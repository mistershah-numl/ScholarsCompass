import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { userRoles, users } from "@/lib/db/schema";
import { readSettingsFresh } from "@/lib/settings";
import { SEARCH_PROVIDERS, type KeySource, type SearchProvider } from "./constants";
import { AiUnavailableError } from "./client";
import { decryptKey, listKeys, markKeyFailure, type KeyView } from "./keys";
import { blockMessage, decideKeySource } from "./policy";
import { classifyFailure, providerErrorMessage } from "./provider-http";
import { parseAiSettings, policyForFeature } from "./settings";
import { recordUsage } from "./usage";

/**
 * resolveSearch (BP §4.1): grounding search through Tavily, Brave, Serper and
 * Exa behind one interface. Several providers can run together; the key policy
 * decides whether the user's or the platform's search keys are used.
 */

export type SearchResult = { title: string; url: string; snippet: string; provider: SearchProvider };

export interface ResolvedSearchClient {
  provider: SearchProvider;
  keySource: KeySource;
  keyId: string;
  search(query: string, options?: { count?: number }): Promise<SearchResult[]>;
}

type Fetch = typeof fetch;

async function callProvider(provider: SearchProvider, key: string, query: string, count: number, fetchImpl: Fetch): Promise<SearchResult[]> {
  const json = async (url: string, init: RequestInit) => {
    const res = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(20_000), cache: "no-store" });
    const body = await res.text();
    if (!res.ok) {
      const failure = classifyFailure(res.status, providerErrorMessage(body, key));
      throw Object.assign(new Error(failure.message), { failure });
    }
    return JSON.parse(body) as Record<string, unknown>;
  };
  const post = (body: unknown, headers: Record<string, string>) => ({
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  switch (provider) {
    case "tavily": {
      const data = await json("https://api.tavily.com/search", post({ query, max_results: count }, { authorization: `Bearer ${key}` }));
      return ((data.results as Record<string, unknown>[]) ?? []).map((r) => ({ title: s(r.title), url: s(r.url), snippet: s(r.content), provider }));
    }
    case "brave": {
      const url = `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=${count}`;
      const data = await json(url, { headers: { "x-subscription-token": key, accept: "application/json" } });
      const web = (data.web as { results?: Record<string, unknown>[] } | undefined)?.results ?? [];
      return web.map((r) => ({ title: s(r.title), url: s(r.url), snippet: s(r.description), provider }));
    }
    case "serper": {
      const data = await json("https://google.serper.dev/search", post({ q: query, num: count }, { "x-api-key": key }));
      return ((data.organic as Record<string, unknown>[]) ?? []).map((r) => ({ title: s(r.title), url: s(r.link), snippet: s(r.snippet), provider }));
    }
    case "exa": {
      const data = await json(
        "https://api.exa.ai/search",
        post({ query, numResults: count, contents: { highlights: { numSentences: 2 } } }, { "x-api-key": key }),
      );
      return ((data.results as Record<string, unknown>[]) ?? []).map((r) => ({
        title: s(r.title),
        url: s(r.url),
        snippet: Array.isArray(r.highlights) ? (r.highlights as unknown[]).map(s).join(" … ") : s(r.text),
        provider,
      }));
    }
  }
}

function pickPerProvider(keys: KeyView[]): KeyView[] {
  const out: KeyView[] = [];
  for (const provider of SEARCH_PROVIDERS) {
    const own = keys.filter((k) => k.provider === provider && k.status === "active");
    const key = own.find((k) => k.isDefault) ?? own[0];
    if (key) out.push(key);
  }
  return out;
}

function clientFor(key: KeyView, source: KeySource, userId: string | null, fetchImpl: Fetch): ResolvedSearchClient {
  const provider = key.provider as SearchProvider;
  return {
    provider,
    keySource: source,
    keyId: key.id,
    async search(query, options = {}) {
      const count = Math.min(Math.max(options.count ?? 10, 1), 20);
      const requestId = randomUUID();
      const started = Date.now();
      const base = { requestId, userId, feature: "search", provider, model: provider, keySource: source, keyId: key.id, tokensIn: 0, tokensOut: 0, estCostUsd: null };
      try {
        const results = await callProvider(provider, await decryptKey(key.id), query.slice(0, 400), count, fetchImpl);
        await recordUsage({ ...base, latencyMs: Date.now() - started, status: "ok" });
        return results.filter((r) => /^https?:\/\//.test(r.url));
      } catch (error) {
        const failure = (error as { failure?: ReturnType<typeof classifyFailure> }).failure;
        const message = failure?.message ?? "The search provider could not be reached.";
        await recordUsage({ ...base, latencyMs: Date.now() - started, status: "error", errorCode: failure?.status ?? "network", errorMessage: message });
        if (failure?.status === "invalid" || failure?.status === "quota_exceeded") await markKeyFailure(key.id, failure.status, message);
        throw new AiUnavailableError("provider_error", `${provider} search failed: ${message}`);
      }
    },
  };
}

export async function resolveSearch(userId: string | null, fetchImpl: Fetch = fetch): Promise<ResolvedSearchClient[]> {
  const ai = parseAiSettings((await readSettingsFresh()).ai);
  let override: "default" | "force_platform" | "force_byok" | "blocked" = "force_platform";
  let isElevated = true;
  if (userId) {
    const [row] = await db
      .select({ override: users.aiOverride, role: userRoles.role })
      .from(users)
      .leftJoin(userRoles, eq(userRoles.userId, users.id))
      .where(eq(users.id, userId));
    if (!row) throw new AiUnavailableError("ai_blocked", "Your account could not be found.");
    override = row.override;
    isElevated = row.role !== null;
  }
  const userKeys = userId ? (await listKeys({ type: "user", userId })).filter((k) => (SEARCH_PROVIDERS as readonly string[]).includes(k.provider)) : [];
  const usableUserKeys = pickPerProvider(userKeys);
  const platformKeys = pickPerProvider(await listKeys({ type: "platform" }));
  const decision = decideKeySource({
    policy: policyForFeature(ai, "search"),
    override,
    userKey: usableUserKeys.length ? "ok" : userKeys.length ? "invalid" : "none",
    platform: platformKeys.length ? { available: true, limit: "ok" } : { available: false },
    fallbackAllowed: ai.fallbackToPlatformOnUserKeyFailure,
  });
  if (!decision.ok) {
    if (decision.reason === "no_platform_key") {
      throw new AiUnavailableError(
        "not_configured",
        isElevated ? "No web search key is configured. Add a Tavily, Brave, Serper or Exa key in Admin → AI → Keys." : "Web search is not set up on this platform yet.",
      );
    }
    throw new AiUnavailableError(decision.reason, blockMessage(decision.reason, isElevated));
  }
  const chosen = decision.source === "user" ? usableUserKeys : platformKeys;
  return chosen.map((key) => clientFor(key, decision.source, userId, fetchImpl));
}
