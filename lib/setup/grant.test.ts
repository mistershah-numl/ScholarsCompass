import { describe, expect, it } from "vitest";
import { checkSetupToken, createSetupGrant, SETUP_GRANT_TTL_MS, verifySetupGrant } from "./index";

describe("setup grant", () => {
  it("checks the setup token exactly", () => {
    expect(checkSetupToken(process.env.SETUP_TOKEN!)).toBe(true);
    expect(checkSetupToken(` ${process.env.SETUP_TOKEN!} `)).toBe(true);
    expect(checkSetupToken("wrong")).toBe(false);
  });
  it("verifies a fresh grant and rejects expired or forged ones", () => {
    const now = Date.now();
    const grant = createSetupGrant(now);
    expect(verifySetupGrant(grant, now)).toBe(true);
    expect(verifySetupGrant(grant, now + SETUP_GRANT_TTL_MS + 1)).toBe(false);
    const [, sig] = grant.split(".");
    expect(verifySetupGrant(`${now + 10 * SETUP_GRANT_TTL_MS}.${sig}`, now)).toBe(false);
    expect(verifySetupGrant(undefined, now)).toBe(false);
    expect(verifySetupGrant("garbage", now)).toBe(false);
  });
});
