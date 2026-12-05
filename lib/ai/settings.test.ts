import { describe, expect, it } from "vitest";
import { estimateCostUsd, monthKey, startOfUtcDay } from "./pricing";
import { parseAiSettings, policyForFeature } from "./settings";

describe("ai settings", () => {
  it("fills safe defaults", () => {
    const s = parseAiSettings({});
    expect(s).toMatchObject({
      defaultPolicy: "hybrid",
      byokExemptFromCredits: true,
      fallbackToPlatformOnUserKeyFailure: false,
      allowAdminKeyReveal: false,
      storePromptBodies: false,
      logRetentionDays: 30,
    });
  });
  it("falls back to defaults on corrupt data and honours per-feature policies", () => {
    expect(parseAiSettings({ defaultPolicy: "nonsense" }).defaultPolicy).toBe("hybrid");
    const s = parseAiSettings({ defaultPolicy: "platform", featurePolicies: { coach: "byok" } });
    expect(policyForFeature(s, "coach")).toBe("byok");
    expect(policyForFeature(s, "discovery")).toBe("platform");
  });
});

describe("pricing", () => {
  it("estimates cost per 1M tokens", () => {
    expect(estimateCostUsd(1_000_000, 500_000, { inputPerMtok: 4, outputPerMtok: 20 })).toBe(14);
    expect(estimateCostUsd(1234, 567, { inputPerMtok: 0.1, outputPerMtok: 0.5 })).toBeCloseTo(0.000407, 6);
    expect(estimateCostUsd(10, 10, null)).toBeNull();
  });
  it("uses UTC boundaries", () => {
    const d = new Date("2026-12-31T23:30:00Z");
    expect(monthKey(d)).toBe("2026-12");
    expect(startOfUtcDay(d).toISOString()).toBe("2026-12-31T00:00:00.000Z");
  });
});
