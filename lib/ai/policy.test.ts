import { describe, expect, it } from "vitest";
import { KEY_POLICIES, USER_AI_OVERRIDES } from "./constants";
import { blockMessage, decideKeySource, type KeyDecisionInput, type PlatformState, type UserKeyState } from "./policy";

const OK: PlatformState = { available: true, limit: "ok" };
const NONE: PlatformState = { available: false };
const BUDGET: PlatformState = { available: true, limit: "budget_reached" };
const DAILY: PlatformState = { available: true, limit: "daily_limit_reached" };

const base: KeyDecisionInput = { policy: "hybrid", override: "default", userKey: "none", platform: OK, fallbackAllowed: false };
const decide = (patch: Partial<KeyDecisionInput>) => decideKeySource({ ...base, ...patch });

describe("hybrid policy matrix (BP §4.3, DoD #3)", () => {
  it("uses the user's key when it works, and the platform key only when allowed as fallback", () => {
    expect(decide({ userKey: "ok" })).toEqual({ ok: true, source: "user", fallback: null });
    expect(decide({ userKey: "ok", fallbackAllowed: true })).toEqual({ ok: true, source: "user", fallback: "platform" });
    expect(decide({ userKey: "ok", fallbackAllowed: true, platform: BUDGET })).toEqual({ ok: true, source: "user", fallback: null });
  });
  it("uses the platform key when the user has none", () => {
    expect(decide({ userKey: "none" })).toEqual({ ok: true, source: "platform", fallback: null });
    expect(decide({ userKey: "none", platform: NONE })).toEqual({ ok: false, reason: "no_platform_key" });
    expect(decide({ userKey: "none", platform: BUDGET })).toEqual({ ok: false, reason: "platform_budget_reached" });
    expect(decide({ userKey: "none", platform: DAILY })).toEqual({ ok: false, reason: "daily_limit_reached" });
  });
  it("an invalid or capped user key fails clearly instead of silently spending platform money", () => {
    expect(decide({ userKey: "invalid" })).toEqual({ ok: false, reason: "user_key_invalid" });
    expect(decide({ userKey: "capped" })).toEqual({ ok: false, reason: "user_key_capped" });
    expect(decide({ userKey: "invalid", fallbackAllowed: true })).toEqual({ ok: true, source: "platform", fallback: null });
    expect(decide({ userKey: "capped", fallbackAllowed: true, platform: NONE })).toEqual({ ok: false, reason: "user_key_capped" });
  });
});

describe("platform-only and BYOK-only", () => {
  it("platform-only ignores user keys", () => {
    expect(decide({ policy: "platform", userKey: "ok" })).toEqual({ ok: true, source: "platform", fallback: null });
    expect(decide({ policy: "platform", platform: NONE })).toEqual({ ok: false, reason: "no_platform_key" });
  });
  it("BYOK-only blocks until the user adds a working key (DoD #4)", () => {
    expect(decide({ policy: "byok" })).toEqual({ ok: false, reason: "byok_required" });
    expect(decide({ policy: "byok", userKey: "invalid", fallbackAllowed: true })).toEqual({ ok: false, reason: "user_key_invalid" });
    expect(decide({ policy: "byok", userKey: "ok" })).toEqual({ ok: true, source: "user", fallback: null });
  });
});

describe("per-user overrides", () => {
  it("blocked beats everything; force overrides the policy", () => {
    expect(decide({ override: "blocked", userKey: "ok" })).toEqual({ ok: false, reason: "ai_blocked" });
    expect(decide({ override: "force_platform", userKey: "ok" })).toEqual({ ok: true, source: "platform", fallback: null });
    expect(decide({ override: "force_byok", policy: "platform" })).toEqual({ ok: false, reason: "byok_required" });
  });
  it("every combination returns a decision with a readable message", () => {
    const states: UserKeyState[] = ["none", "ok", "invalid", "capped"];
    for (const policy of KEY_POLICIES)
      for (const override of USER_AI_OVERRIDES)
        for (const userKey of states)
          for (const platform of [OK, NONE, BUDGET, DAILY])
            for (const fallbackAllowed of [true, false]) {
              const d = decideKeySource({ policy, override, userKey, platform, fallbackAllowed });
              if (d.ok) {
                if (d.source === "user") expect(userKey).toBe("ok");
                if (d.source === "platform") expect(platform).toEqual(OK);
              } else {
                expect(blockMessage(d.reason, false).length).toBeGreaterThan(10);
              }
            }
  });
});
