import { describe, expect, it } from "vitest";
import { withStrictSsl } from "@/lib/db/url";

describe("withStrictSsl", () => {
  it("upgrades sslmode=require to verify-full and keeps other params", () => {
    const out = withStrictSsl("postgresql://u:p@host/db?sslmode=require&channel_binding=require");
    expect(new URL(out).searchParams.get("sslmode")).toBe("verify-full");
    expect(new URL(out).searchParams.get("channel_binding")).toBe("require");
  });

  it("leaves URLs without sslmode alone", () => {
    expect(withStrictSsl("postgres://app:pw@postgres:5432/app")).toBe("postgres://app:pw@postgres:5432/app");
  });
});
