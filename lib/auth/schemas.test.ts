import { describe, expect, it } from "vitest";
import { safeNext } from "./schemas";

describe("safeNext", () => {
  it("only allows same-site relative paths", () => {
    expect(safeNext("/dashboard/admin")).toBe("/dashboard/admin");
    expect(safeNext("//evil.com")).toBe("/dashboard");
    expect(safeNext("https://evil.com")).toBe("/dashboard");
    expect(safeNext("/\\evil.com")).toBe("/dashboard");
    expect(safeNext(null)).toBe("/dashboard");
  });
});
