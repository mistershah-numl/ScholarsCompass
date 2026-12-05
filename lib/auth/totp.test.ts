import { describe, expect, it } from "vitest";
import { currentStep, generateTotpCode, generateTotpSecret, verifyTotp } from "./totp";
import { generateRecoveryCodes, hashRecoveryCode, normalizeRecoveryCode } from "./recovery-codes";

describe("totp", () => {
  const secret = generateTotpSecret();
  const now = 1_800_000_000_000;

  it("accepts the current code and ±1 step of drift", () => {
    expect(verifyTotp(secret, generateTotpCode(secret, now), null, now)).toBe(currentStep(now));
    expect(verifyTotp(secret, generateTotpCode(secret, now - 30_000), null, now)).toBe(currentStep(now) - 1);
    expect(verifyTotp(secret, generateTotpCode(secret, now + 30_000), null, now)).toBe(currentStep(now) + 1);
    expect(verifyTotp(secret, generateTotpCode(secret, now - 120_000), null, now)).toBeNull();
  });
  it("rejects replays of a used step", () => {
    const code = generateTotpCode(secret, now);
    const step = verifyTotp(secret, code, null, now)!;
    expect(verifyTotp(secret, code, step, now)).toBeNull();
    expect(verifyTotp(secret, generateTotpCode(secret, now - 30_000), step, now)).toBeNull();
  });
  it("rejects malformed codes and accepts a spaced code", () => {
    expect(verifyTotp(secret, "12345", null, now)).toBeNull();
    expect(verifyTotp(secret, "abcdef", null, now)).toBeNull();
    const code = generateTotpCode(secret, now);
    expect(verifyTotp(secret, `${code.slice(0, 3)} ${code.slice(3)}`, null, now)).not.toBeNull();
  });
});

describe("recovery codes", () => {
  it("generates 10 unique formatted codes", () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) expect(c).toMatch(/^[a-z0-9]{4}-[a-z0-9]{4}$/);
  });
  it("hashes the normalised form", () => {
    const [code] = generateRecoveryCodes(1);
    expect(hashRecoveryCode(code.toUpperCase())).toBe(hashRecoveryCode(code));
    expect(normalizeRecoveryCode(` ${code.toUpperCase()} `)).toBe(normalizeRecoveryCode(code));
  });
});
