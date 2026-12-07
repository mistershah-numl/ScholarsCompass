import { describe, expect, it } from "vitest";
import { buildCsp, generateNonce } from "./csp";

describe("csp", () => {
  it("nonces scripts and forbids framing and plugins", () => {
    const csp = buildCsp("abc123");
    expect(csp).toContain("script-src 'self' 'nonce-abc123' 'strict-dynamic'");
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("upgrade-insecure-requests");
  });
  it("relaxes only what dev tooling needs", () => {
    const csp = buildCsp("n", { dev: true });
    expect(csp).toContain("'unsafe-eval'");
    expect(csp).not.toContain("upgrade-insecure-requests");
  });
  it("generates unique base64 nonces", () => {
    const a = generateNonce();
    expect(a).toMatch(/^[A-Za-z0-9+/]{22}==$/);
    expect(generateNonce()).not.toBe(a);
  });
});

describe("storageOrigins", () => {
  it("allows only the configured bucket origin", async () => {
    const { storageOrigins, buildCsp } = await import("./csp");
    expect(storageOrigins({})).toEqual([]);
    expect(storageOrigins({ S3_BUCKET: "docs", S3_ENDPOINT: "https://acct.r2.cloudflarestorage.com", S3_FORCE_PATH_STYLE: "true" })).toEqual(["https://acct.r2.cloudflarestorage.com"]);
    expect(storageOrigins({ S3_BUCKET: "docs", S3_ENDPOINT: "https://acct.r2.cloudflarestorage.com" })).toEqual(["https://docs.acct.r2.cloudflarestorage.com"]);
    expect(storageOrigins({ S3_BUCKET: "docs", S3_REGION: "eu-west-1" })).toEqual(["https://docs.s3.eu-west-1.amazonaws.com"]);
    const csp = buildCsp("n", { fileOrigins: ["https://docs.example"] });
    expect(csp).toContain("frame-src 'self' https://challenges.cloudflare.com https://docs.example");
    expect(csp).toContain("frame-ancestors 'none'");
  });
});
