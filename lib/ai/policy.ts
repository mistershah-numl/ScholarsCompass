import type { KeyPolicy, KeySource, UserAiOverride } from "./constants";

/**
 * Pure key-source decision (BP §4.3). No I/O: every combination is covered by
 * the policy matrix test.
 */

/** State of the user's best own key for this feature. */
export type UserKeyState = "none" | "ok" | "invalid" | "capped";

export type PlatformState =
  | { available: false }
  | { available: true; limit: "ok" | "budget_reached" | "daily_limit_reached" };

export type KeyDecisionInput = {
  policy: KeyPolicy;
  override: UserAiOverride;
  userKey: UserKeyState;
  platform: PlatformState;
  /** Admin toggle: retry with the platform key when the user's key fails. */
  fallbackAllowed: boolean;
};

export type BlockReason =
  | "ai_blocked"
  | "byok_required"
  | "user_key_invalid"
  | "user_key_capped"
  | "no_platform_key"
  | "platform_budget_reached"
  | "daily_limit_reached";

export type KeyDecision =
  | { ok: true; source: KeySource; fallback: "platform" | null }
  | { ok: false; reason: BlockReason };

function platformOrBlock(platform: PlatformState): KeyDecision {
  if (!platform.available) return { ok: false, reason: "no_platform_key" };
  if (platform.limit === "budget_reached") return { ok: false, reason: "platform_budget_reached" };
  if (platform.limit === "daily_limit_reached") return { ok: false, reason: "daily_limit_reached" };
  return { ok: true, source: "platform", fallback: null };
}

function userKeyBlock(state: Exclude<UserKeyState, "ok">): KeyDecision {
  if (state === "invalid") return { ok: false, reason: "user_key_invalid" };
  if (state === "capped") return { ok: false, reason: "user_key_capped" };
  return { ok: false, reason: "byok_required" };
}

export function decideKeySource(input: KeyDecisionInput): KeyDecision {
  if (input.override === "blocked") return { ok: false, reason: "ai_blocked" };
  const policy: KeyPolicy =
    input.override === "force_platform" ? "platform" : input.override === "force_byok" ? "byok" : input.policy;

  if (policy === "platform") return platformOrBlock(input.platform);

  if (policy === "byok") {
    return input.userKey === "ok" ? { ok: true, source: "user", fallback: null } : userKeyBlock(input.userKey);
  }

  // Hybrid.
  const platform = platformOrBlock(input.platform);
  if (input.userKey === "ok") {
    return { ok: true, source: "user", fallback: input.fallbackAllowed && platform.ok ? "platform" : null };
  }
  if (input.userKey === "none") return platform;
  // The user has a key but it cannot be used: fail clearly unless fallback is allowed.
  return input.fallbackAllowed && platform.ok ? platform : userKeyBlock(input.userKey);
}

/** Safe, user-facing explanation for a blocked request. */
export function blockMessage(reason: BlockReason, isAdmin: boolean): string {
  switch (reason) {
    case "ai_blocked":
      return "AI features are turned off for your account. Contact the administrator if you think this is a mistake.";
    case "byok_required":
      return "Add your own API key in Settings → API keys to use this feature.";
    case "user_key_invalid":
      return "Your API key was rejected by the provider. Update or test it in Settings → API keys.";
    case "user_key_capped":
      return "Your API key reached the monthly spend cap you set. Raise the cap in Settings → API keys or wait until next month.";
    case "no_platform_key":
      return isAdmin
        ? "No platform API key is configured for this feature. Add one in Admin → AI → Keys."
        : "AI is not available right now: the administrator has not configured it yet.";
    case "platform_budget_reached":
      return isAdmin
        ? "The monthly platform AI budget has been reached. Raise it in Admin → AI → Policy."
        : "AI is paused for this month: the platform budget has been reached. You can add your own API key in Settings → API keys.";
    case "daily_limit_reached":
      return "You reached today's AI limit. It resets at midnight UTC, or you can add your own API key in Settings → API keys.";
  }
}
