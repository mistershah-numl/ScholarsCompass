/**
 * Dependency-free AI constants, safe to import from client components.
 * Model IDs are NOT listed here except as editable seed defaults (BP §4.4);
 * admins pick models from each provider's live model list.
 */

export const AI_PROVIDERS = ["anthropic", "openai", "google", "openrouter", "groq"] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

export const SEARCH_PROVIDERS = ["tavily", "brave", "serper", "exa"] as const;
export type SearchProvider = (typeof SEARCH_PROVIDERS)[number];

export const KEY_PROVIDERS = [...AI_PROVIDERS, ...SEARCH_PROVIDERS] as const;
export type KeyProvider = (typeof KEY_PROVIDERS)[number];

export const isAiProvider = (p: string): p is AiProvider => (AI_PROVIDERS as readonly string[]).includes(p);
export const isSearchProvider = (p: string): p is SearchProvider => (SEARCH_PROVIDERS as readonly string[]).includes(p);

export const AI_FEATURES = [
  "discovery",
  "professor_finding",
  "coach",
  "opportunity_chat",
  "professor_chat",
  "cv_tailor",
  "cv_repair",
  "email_draft",
  "sop",
  "ocr",
  "embedding",
  "mail_classify",
] as const;
export type AiFeature = (typeof AI_FEATURES)[number];

export const KEY_POLICIES = ["platform", "byok", "hybrid"] as const;
export type KeyPolicy = (typeof KEY_POLICIES)[number];

export const KEY_STATUSES = ["active", "invalid", "revoked", "quota_exceeded"] as const;
export type KeyStatus = (typeof KEY_STATUSES)[number];

export const KEY_SOURCES = ["platform", "user"] as const;
export type KeySource = (typeof KEY_SOURCES)[number];

export const USER_AI_OVERRIDES = ["default", "force_platform", "force_byok", "blocked"] as const;
export type UserAiOverride = (typeof USER_AI_OVERRIDES)[number];

export const PROVIDER_INFO: Record<KeyProvider, { label: string; keyUrl: string; placeholder: string }> = {
  anthropic: { label: "Anthropic (Claude)", keyUrl: "https://platform.claude.com/settings/keys", placeholder: "sk-ant-…" },
  openai: { label: "OpenAI", keyUrl: "https://platform.openai.com/api-keys", placeholder: "sk-…" },
  google: { label: "Google (Gemini)", keyUrl: "https://aistudio.google.com/apikey", placeholder: "AIza…" },
  openrouter: { label: "OpenRouter", keyUrl: "https://openrouter.ai/settings/keys", placeholder: "sk-or-…" },
  groq: { label: "Groq", keyUrl: "https://console.groq.com/keys", placeholder: "gsk_…" },
  tavily: { label: "Tavily (search)", keyUrl: "https://app.tavily.com/home", placeholder: "tvly-…" },
  brave: { label: "Brave Search", keyUrl: "https://api-dashboard.search.brave.com/app/keys", placeholder: "BSA…" },
  serper: { label: "Serper (Google search)", keyUrl: "https://serper.dev/api-key", placeholder: "API key" },
  exa: { label: "Exa (search)", keyUrl: "https://dashboard.exa.ai/api-keys", placeholder: "API key" },
};

export const AI_FEATURE_LABELS: Record<AiFeature, string> = {
  discovery: "Opportunity discovery",
  professor_finding: "Professor finding",
  coach: "AI Coach",
  opportunity_chat: "Opportunity chat",
  professor_chat: "Professor chat",
  cv_tailor: "CV tailoring",
  cv_repair: "CV LaTeX repair",
  email_draft: "Email drafting",
  sop: "Statements of purpose",
  ocr: "Document OCR",
  embedding: "Semantic matching (embeddings)",
  mail_classify: "Mailbox reply classification",
};

export const KEY_POLICY_LABELS: Record<KeyPolicy, { title: string; description: string }> = {
  platform: {
    title: "Platform keys only",
    description: "Everyone uses your keys. Limits and budgets apply to normal users.",
  },
  byok: {
    title: "Bring your own key",
    description: "Users must add their own API key to use AI features. Your keys are never used for them.",
  },
  hybrid: {
    title: "Hybrid (recommended)",
    description: "A user's own key is used when they have one; otherwise your platform key, within limits.",
  },
};

export const USER_AI_OVERRIDE_LABELS: Record<UserAiOverride, string> = {
  default: "Follow the platform policy",
  force_platform: "Always use platform keys",
  force_byok: "Require their own key",
  blocked: "Block AI for this user",
};

export const KEY_STATUS_LABELS: Record<KeyStatus, string> = {
  active: "Active",
  invalid: "Invalid",
  revoked: "Disabled",
  quota_exceeded: "Out of credit",
};

/** Providers that can serve each kind of request. */
export const EMBEDDING_PROVIDERS: readonly AiProvider[] = ["openai", "google"];
export function providersForFeature(feature: AiFeature): readonly AiProvider[] {
  return feature === "embedding" ? EMBEDDING_PROVIDERS : AI_PROVIDERS;
}

/**
 * The only built-in model IDs: editable seed defaults for Anthropic. Every
 * other provider's models are chosen by an admin from the provider's live list.
 */
export const SEED_DEFAULT_MODELS: Partial<Record<AiProvider, string>> = {
  anthropic: "claude-opus-5-5",
};

/** Seed prices in USD per 1M tokens (editable in Admin → AI → Prices). */
export const SEED_MODEL_PRICES: { provider: AiProvider; model: string; input: number; output: number }[] = [
  { provider: "anthropic", model: "claude-opus-5-5", input: 4, output: 20 },
  { provider: "anthropic", model: "claude-sonnet-5-5", input: 2, output: 10 },
  { provider: "anthropic", model: "claude-haiku-5-5", input: 0.1, output: 0.5 },
];

export const DEFAULT_MAX_OUTPUT_TOKENS = 16_000;
export const DEFAULT_TIMEOUT_MS = 120_000;
