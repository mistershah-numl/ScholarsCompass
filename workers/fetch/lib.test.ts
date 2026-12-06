import { describe, expect, it } from "vitest";
import { checkUrl, isBlockedAddress, validateRenderRequest } from "./lib.mjs";

describe("fetch worker url rules", () => {
  it.each(["https://www.example.edu/faculty", "http://example.org/a?b=1"])("allows %s", (u) => expect(checkUrl(u)).toBeNull());
  it.each(["file:///etc/passwd", "http://localhost/", "http://a.internal/", "http://example.org:8080/", "http://user:pw@example.org/", "nope"])("rejects %s", (u) =>
    expect(checkUrl(u)).not.toBeNull(),
  );
  it("blocks private and metadata addresses", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "169.254.169.254", "192.168.1.1", "::1", "fd00::1", "::ffff:127.0.0.1"]) expect(isBlockedAddress(ip)).toBe(true);
    for (const ip of ["8.8.8.8", "2606:4700:4700::1111"]) expect(isBlockedAddress(ip)).toBe(false);
  });
  it("clamps the timeout", () => {
    expect(validateRenderRequest({ url: "https://example.edu", timeoutMs: 999_999 })).toMatchObject({ ok: true, timeoutMs: 45_000 });
    expect(validateRenderRequest({ url: "ftp://x" }).ok).toBe(false);
  });
});
