import { describe, expect, it } from "vitest";
import { isUniqueViolation, pgErrorCode } from "./errors";

describe("pgErrorCode", () => {
  it("reads the code directly or through a wrapper's cause", () => {
    expect(pgErrorCode({ code: "23505" })).toBe("23505");
    expect(pgErrorCode(Object.assign(new Error("Failed query"), { cause: { code: "23505" } }))).toBe("23505");
    expect(isUniqueViolation(new Error("Failed query", { cause: { code: "23505" } }))).toBe(true);
    expect(isUniqueViolation(new Error("other", { cause: { code: "28P01" } }))).toBe(false);
    expect(pgErrorCode(null)).toBeUndefined();
  });
});
