import { describe, expect, it } from "vitest";
import { REDACTED, scrubSecrets, scrubString } from "@/lib/security/redact";

describe("scrubString", () => {
  it.each([
    ["anthropic", "sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123"],
    ["openai", "sk-proj-abcdefghijklmnopqrstuvwxyz012345"],
    ["openrouter", "sk-or-v1-0123456789abcdef0123456789abcdef"],
    ["google", "AIzaSyA1234567890abcdefghijklmnopqrstu"],
    ["groq", "gsk_abcdefghijklmnopqrstuvwxyz0123"],
    ["tavily", "tvly-abcdefghijklmnopqrstuv"],
  ])("masks %s keys inside text", (_provider, key) => {
    const out = scrubString(`request failed for key ${key} with 401`);
    expect(out).not.toContain(key);
    expect(out).toContain(REDACTED);
  });

  it("masks bearer tokens and database passwords", () => {
    expect(scrubString("Authorization: Bearer abcdef0123456789abcdef")).not.toContain("abcdef0123456789abcdef");
    expect(scrubString("postgresql://app:s3cretPass@host/db")).toBe(`postgresql://app:${REDACTED}@host/db`);
  });

  it("leaves ordinary text alone", () => {
    expect(scrubString("Discovery run finished: 22 verified, 9 skipped")).toBe(
      "Discovery run finished: 22 verified, 9 skipped",
    );
  });
});

describe("scrubSecrets", () => {
  it("redacts sensitive fields at any depth without mutating the input", () => {
    const input = { user: "u1", apiKey: "plain-value", nested: { password: "pw", list: [{ token: "t" }] } };
    const out = scrubSecrets(input);
    expect(out.apiKey).toBe(REDACTED);
    expect(out.nested.password).toBe(REDACTED);
    expect(out.nested.list[0].token).toBe(REDACTED);
    expect(out.user).toBe("u1");
    expect(input.apiKey).toBe("plain-value");
  });

  it("scrubs error messages", () => {
    const err = scrubSecrets(new Error("bad key sk-ant-api03-abcdefghijklmnopqrstuvwxyz"));
    expect(err.message).not.toContain("sk-ant");
  });
});
