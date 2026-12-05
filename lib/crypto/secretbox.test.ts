import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { open, openFromText, safeEqual, seal, sealToText, setKeyRingForTests } from "./secretbox";

afterEach(() => setKeyRingForTests(undefined));

describe("secretbox", () => {
  it("round-trips and never stores plaintext", () => {
    const sealed = seal("sk-super-secret", "ctx");
    expect(JSON.stringify(sealed)).not.toContain("sk-super-secret");
    expect(open(sealed, "ctx")).toBe("sk-super-secret");
    expect(openFromText(sealToText("x", "c"), "c")).toBe("x");
  });
  it("uses a fresh IV each time", () => {
    expect(seal("same", "c").ct).not.toBe(seal("same", "c").ct);
  });
  it("rejects tampering and the wrong context", () => {
    const sealed = seal("value", "totp:user-1");
    expect(() => open(sealed, "totp:user-2")).toThrow();
    const ct = Buffer.from(sealed.ct, "base64");
    ct[0] ^= 1;
    expect(() => open({ ...sealed, ct: ct.toString("base64") }, "totp:user-1")).toThrow();
  });
  it("opens values sealed under an older key version after rotation", () => {
    const k1 = randomBytes(32);
    setKeyRingForTests({ 1: k1 });
    const old = seal("legacy", "c");
    setKeyRingForTests({ 1: k1, 2: randomBytes(32) });
    expect(seal("new", "c").v).toBe(2);
    expect(open(old, "c")).toBe("legacy");
    setKeyRingForTests({ 2: randomBytes(32) });
    expect(() => open(old, "c")).toThrow(/key version 1/);
  });
  it("safeEqual compares in constant time and handles length differences", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
  });
});
