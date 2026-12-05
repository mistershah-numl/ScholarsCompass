import { describe, expect, it } from "vitest";
import { csvCell, parseAuditFilter } from "./filters";

describe("parseAuditFilter", () => {
  it("keeps valid values and drops invalid ones", () => {
    const params = new URLSearchParams({ user: "not-a-uuid", action: "key.", from: "2026-01-02", to: "bad" });
    const { filter, raw } = parseAuditFilter((n) => params.get(n));
    expect(filter.userId).toBeUndefined();
    expect(filter.action).toBe("key.");
    expect(filter.from?.toISOString()).toBe("2026-01-02T00:00:00.000Z");
    expect(filter.to).toBeUndefined();
    expect(raw.to).toBe("");
  });
  it("makes the end date inclusive", () => {
    const { filter } = parseAuditFilter((n) => (n === "to" ? "2026-03-01" : null));
    expect(filter.to?.toISOString()).toBe("2026-03-02T00:00:00.000Z");
  });
});

describe("csvCell", () => {
  it("quotes and escapes", () => {
    expect(csvCell('a "b"')).toBe('"a ""b"""');
    expect(csvCell(null)).toBe('""');
    expect(csvCell({ a: 1 })).toBe('"{""a"":1}"');
  });
  it("neutralises formulas", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe(`"'=HYPERLINK(1)"`);
    expect(csvCell("-1")).toBe(`"'-1"`);
  });
});
