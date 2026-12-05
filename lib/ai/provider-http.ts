import type { AiProvider, KeyProvider } from "./constants";

/**
 * Direct HTTP checks against provider APIs: key tests (BP §4.2) and live model
 * lists. Key tests use free or near-free endpoints (list models / key info),
 * except search providers, which only expose a 1-result search.
 */

export type KeyTestResult =
  | { ok: true; detail: string }
  | { ok: false; status: "invalid" | "quota_exceeded" | "error"; message: string };

type Fetch = typeof fetch;

const TIMEOUT_MS = 15_000;

type Probe = { url: string; init: RequestInit };

function probeFor(provider: KeyProvider, key: string): Probe {
  const bearer = { authorization: `Bearer ${key}` };
  switch (provider) {
    case "anthropic":
      return { url: "https://api.anthropic.com/v1/models?limit=1", init: { headers: { "x-api-key": key, "anthropic-version": "2023-06-01" } } };
    case "openai":
      return { url: "https://api.openai.com/v1/models", init: { headers: bearer } };
    case "google":
      return { url: "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", init: { headers: { "x-goog-api-key": key } } };
    case "openrouter":
      return { url: "https://openrouter.ai/api/v1/key", init: { headers: bearer } };
    case "groq":
      return { url: "https://api.groq.com/openai/v1/models", init: { headers: bearer } };
    case "tavily":
      return {
        url: "https://api.tavily.com/search",
        init: { method: "POST", headers: { ...bearer, "content-type": "application/json" }, body: JSON.stringify({ query: "test", max_results: 1 }) },
      };
    case "brave":
      return {
        url: "https://api.search.brave.com/res/v1/web/search?q=test&count=1",
        init: { headers: { "x-subscription-token": key, accept: "application/json" } },
      };
    case "serper":
      return {
        url: "https://google.serper.dev/search",
        init: { method: "POST", headers: { "x-api-key": key, "content-type": "application/json" }, body: JSON.stringify({ q: "test", num: 1 }) },
      };
    case "exa":
      return {
        url: "https://api.exa.ai/search",
        init: { method: "POST", headers: { "x-api-key": key, "content-type": "application/json" }, body: JSON.stringify({ query: "test", numResults: 1 }) },
      };
  }
}

/** Pull a human-readable message out of a provider error body, never echoing the key. */
export function providerErrorMessage(body: string, key: string): string {
  let message = "";
  try {
    const json = JSON.parse(body) as Record<string, unknown>;
    const err = json.error;
    if (typeof err === "string") message = err;
    else if (err && typeof err === "object" && typeof (err as { message?: unknown }).message === "string") {
      message = (err as { message: string }).message;
    } else if (typeof json.message === "string") message = json.message;
    else if (typeof json.detail === "string") message = json.detail;
    else if (json.detail && typeof json.detail === "object" && typeof (json.detail as { error?: unknown }).error === "string") {
      message = (json.detail as { error: string }).error;
    }
  } catch {
    message = body;
  }
  message = message.replace(/\s+/g, " ").trim();
  if (key.length >= 8) message = message.split(key).join("[key]");
  // Mask anything else that looks like a credential.
  message = message.replace(/\b(sk|gsk|tvly|AIza|BSA)[-_A-Za-z0-9]{8,}\b/g, "[key]");
  return message.slice(0, 240);
}

const QUOTA_HINT = /quota|credit|billing|insufficient|balance|payment|exceeded your current/i;

/** Map an HTTP failure to a key status. Exported for tests. */
export function classifyFailure(status: number, message: string): Exclude<KeyTestResult, { ok: true }> {
  if (status === 401 || status === 403) {
    return { ok: false, status: "invalid", message: message || "The provider rejected this key." };
  }
  if (status === 402 || (status === 429 && QUOTA_HINT.test(message))) {
    return { ok: false, status: "quota_exceeded", message: message || "The account behind this key is out of credit." };
  }
  if (status === 429) {
    return { ok: false, status: "error", message: "The provider is rate-limiting this key right now. Try again in a minute." };
  }
  return { ok: false, status: "error", message: message ? `Provider error (HTTP ${status}): ${message}` : `Provider error (HTTP ${status}).` };
}

export async function testProviderKey(provider: KeyProvider, key: string, fetchImpl: Fetch = fetch): Promise<KeyTestResult> {
  const probe = probeFor(provider, key);
  let res: Response;
  try {
    res = await fetchImpl(probe.url, { ...probe.init, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  } catch (error) {
    const timedOut = (error as { name?: string }).name === "TimeoutError";
    return { ok: false, status: "error", message: timedOut ? "The provider did not answer within 15 seconds." : "Could not reach the provider." };
  }
  const body = await res.text().catch(() => "");
  if (!res.ok) return classifyFailure(res.status, providerErrorMessage(body, key));
  if (provider === "openrouter") {
    try {
      const data = (JSON.parse(body) as { data?: { limit_remaining?: number | null } }).data;
      if (typeof data?.limit_remaining === "number" && data.limit_remaining <= 0) {
        return { ok: false, status: "quota_exceeded", message: "This OpenRouter key has no credit left." };
      }
    } catch {
      /* body shape changed; the 200 is still a valid key */
    }
  }
  return { ok: true, detail: "The provider accepted this key." };
}

export type ProviderModel = { id: string; label: string };

/** Live model list for a provider, used by the admin model picker. */
export async function listProviderModels(provider: AiProvider, key: string, fetchImpl: Fetch = fetch): Promise<ProviderModel[]> {
  const get = async (url: string, headers: Record<string, string>) => {
    const res = await fetchImpl(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
    const body = await res.text();
    if (!res.ok) throw new Error(classifyFailure(res.status, providerErrorMessage(body, key)).message);
    return JSON.parse(body) as unknown;
  };
  const bearer = { authorization: `Bearer ${key}` };
  const sortById = (list: ProviderModel[]) => list.sort((a, b) => a.id.localeCompare(b.id));
  switch (provider) {
    case "anthropic": {
      const json = (await get("https://api.anthropic.com/v1/models?limit=1000", { "x-api-key": key, "anthropic-version": "2023-06-01" })) as {
        data: { id: string; display_name?: string }[];
      };
      return json.data.map((m) => ({ id: m.id, label: m.display_name ?? m.id }));
    }
    case "openai":
    case "groq": {
      const url = provider === "openai" ? "https://api.openai.com/v1/models" : "https://api.groq.com/openai/v1/models";
      const json = (await get(url, bearer)) as { data: { id: string }[] };
      return sortById(json.data.map((m) => ({ id: m.id, label: m.id })));
    }
    case "google": {
      const json = (await get("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000", { "x-goog-api-key": key })) as {
        models: { name: string; displayName?: string; supportedGenerationMethods?: string[] }[];
      };
      return sortById(
        json.models
          .filter((m) => m.supportedGenerationMethods?.some((g) => g === "generateContent" || g === "embedContent"))
          .map((m) => ({ id: m.name.replace(/^models\//, ""), label: m.displayName ?? m.name })),
      );
    }
    case "openrouter": {
      const json = (await get("https://openrouter.ai/api/v1/models", bearer)) as { data: { id: string; name?: string }[] };
      return sortById(json.data.map((m) => ({ id: m.id, label: m.name ?? m.id })));
    }
  }
}
