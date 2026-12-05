import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { EnvValidationError, parseEnv } from "@/lib/env";

const neonPooled = "postgresql://u:p@ep-cool-1234-pooler.us-east-2.aws.neon.tech/db?sslmode=require";
const neonDirect = "postgresql://u:p@ep-cool-1234.us-east-2.aws.neon.tech/db?sslmode=require";

function valid(overrides: Record<string, string | undefined> = {}) {
  return {
    DATABASE_URL: neonPooled,
    DIRECT_DATABASE_URL: neonDirect,
    AUTH_SECRET: randomBytes(48).toString("base64url"),
    KEY_ENCRYPTION_SECRET: randomBytes(32).toString("base64"),
    SETUP_TOKEN: randomBytes(24).toString("base64url"),
    ...overrides,
  };
}

function issuesOf(source: Record<string, string | undefined>): string[] {
  try {
    parseEnv(source);
  } catch (error) {
    if (error instanceof EnvValidationError) return error.issues;
    throw error;
  }
  return [];
}

describe("parseEnv", () => {
  it("accepts a complete Neon configuration", () => {
    const env = parseEnv(valid());
    expect(env.DB_DRIVER).toBe("neon");
    expect(env.S3_FORCE_PATH_STYLE).toBe(false);
  });

  it("refuses Neon URLs without sslmode=require", () => {
    const issues = issuesOf(valid({ DATABASE_URL: neonPooled.replace("?sslmode=require", "") }));
    expect(issues.join()).toMatch(/DATABASE_URL: .*sslmode=require/);
  });

  it("requires the direct URL for Neon", () => {
    expect(issuesOf(valid({ DIRECT_DATABASE_URL: undefined })).join()).toMatch(/DIRECT_DATABASE_URL/);
  });

  it("accepts the Vercel integration name DATABASE_URL_UNPOOLED", () => {
    const env = parseEnv(valid({ DIRECT_DATABASE_URL: undefined, DATABASE_URL_UNPOOLED: neonDirect }));
    expect(env.DIRECT_DATABASE_URL).toBe(neonDirect);
  });

  it("allows plain local URLs with the node-postgres driver", () => {
    const env = parseEnv(
      valid({ DB_DRIVER: "node-postgres", DATABASE_URL: "postgres://app:pw@postgres:5432/app", DIRECT_DATABASE_URL: undefined }),
    );
    expect(env.DB_DRIVER).toBe("node-postgres");
  });

  it.each([
    ["missing", undefined],
    ["too short", "abc123"],
    ["placeholder", "changeme"],
    ["repeated", "a".repeat(64)],
    ["low entropy", "abababababababababababababababababab"],
  ])("refuses a %s AUTH_SECRET", (_label, value) => {
    expect(issuesOf(valid({ AUTH_SECRET: value })).join()).toMatch(/AUTH_SECRET/);
  });

  it.each([
    ["missing", undefined],
    ["16 bytes", randomBytes(16).toString("base64")],
    ["not base64", "!".repeat(44)],
    ["all zero bytes", Buffer.alloc(32).toString("base64")],
  ])("refuses a %s KEY_ENCRYPTION_SECRET", (_label, value) => {
    expect(issuesOf(valid({ KEY_ENCRYPTION_SECRET: value })).join()).toMatch(/KEY_ENCRYPTION_SECRET/);
  });

  it("requires a worker secret when a worker URL is set", () => {
    expect(issuesOf(valid({ LATEX_WORKER_URL: "http://latex:8080" })).join()).toMatch(/LATEX_WORKER_SECRET/);
  });

  it("never echoes secret values in errors", () => {
    const weak = "abababababababababababababababababab";
    const issues = issuesOf(valid({ AUTH_SECRET: weak, DATABASE_URL: "postgresql://user:hunter2@host/db" }));
    expect(issues.join()).not.toContain(weak);
    expect(issues.join()).not.toContain("hunter2");
  });
});
