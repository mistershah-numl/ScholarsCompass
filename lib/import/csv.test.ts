import { describe, expect, it } from "vitest";
import { guessMapping, parseCsv, splitList } from "./csv";

describe("CSV import", () => {
  it("parses quotes, doubled quotes, CRLF, a BOM and semicolons", () => {
    const r = parseCsv('﻿Name,University,Notes\r\n"Doe, Jane",Example U,"said ""yes"""\r\n\r\nSam Lee,Hollow,\n');
    expect(r.headers).toEqual(["Name", "University", "Notes"]);
    expect(r.rows).toEqual([
      ["Doe, Jane", "Example U", 'said "yes"'],
      ["Sam Lee", "Hollow", ""],
    ]);
    expect(parseCsv("a;b\n1;2").rows).toEqual([["1", "2"]]);
    expect(parseCsv("a\tb\n1\t2").rows).toEqual([["1", "2"]]);
  });

  it("caps the number of rows", () => {
    const big = ["h", ...Array.from({ length: 50 }, (_, i) => String(i))].join("\n");
    expect(parseCsv(big, 10).rows).toHaveLength(10);
  });

  it("guesses columns from common header names", () => {
    expect(guessMapping("professors", ["Professor", "Institution", "Profile URL", "E-mail", "Notes"])).toMatchObject({ fullName: 0, university: 1, profileUrl: 2, email: 3, notes: 4 });
    expect(guessMapping("opportunities", ["Program", "Link", "Deadline", "Country"])).toMatchObject({ title: 0, officialUrl: 1, deadline: 2, country: 3, institution: null });
  });

  it("splits lists on ; or |", () => {
    expect(splitList("IoT; security | ML ;")).toEqual(["IoT", "security", "ML"]);
  });
});
