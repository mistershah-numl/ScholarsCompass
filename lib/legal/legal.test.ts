import { describe, expect, it } from "vitest";
import type { AppSettings } from "@/lib/settings";
import { privacyMarkdown, termsMarkdown } from "./index";

const settings = (ai: Record<string, unknown>, legal: Record<string, unknown> = {}) =>
  ({ siteName: "Test Compass", supportEmail: "help@example.com", ai, legal, updatedAt: new Date("2026-12-01") }) as unknown as AppSettings;
const facts = { aiProviders: ["anthropic" as const], storageConfigured: true, emailConfigured: false, googleSignIn: false, turnstile: false };

describe("legal pages", () => {
  it("privacy follows the key-reveal and prompt-logging settings", () => {
    const off = privacyMarkdown(settings({}), facts, "1 December 2026");
    expect(off).toContain("**No.**");
    expect(off).toContain("**not stored**");
    expect(off).toContain("Anthropic");
    const on = privacyMarkdown(settings({ allowAdminKeyReveal: true, storePromptBodies: true, logRetentionDays: 14 }), facts, "1 December 2026");
    expect(on).toContain("**Yes.**");
    expect(on).toContain("stored for 14 days");
  });

  it("includes the operator's details and extra text", () => {
    const md = privacyMarkdown(settings({}, { operatorName: "Jane Doe", privacyExtra: "Custom clause." }), facts, "x");
    expect(md).toContain("Jane Doe");
    expect(md).toContain("Custom clause.");
    expect(termsMarkdown(settings({}, { jurisdiction: "Québec, Canada" }), "x")).toContain("Québec, Canada");
  });
});
