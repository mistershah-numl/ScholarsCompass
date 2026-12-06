import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createScholarLookup, parseDblpPerson, parseOrcidEmployments } from "./index";

const fixture = (name: string) => readFileSync(join(process.cwd(), "tests/fixtures/scholar", name), "utf8");
const NOW = new Date("2026-06-01T00:00:00Z");

/** A fetch that serves recorded responses by URL pattern and fails loudly on anything else. */
function recorded(routes: [RegExp, string][]): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = String(input);
    const hit = routes.find(([re]) => re.test(url));
    if (!hit) return new Response("{}", { status: 404 });
    return new Response(fixture(hit[1]), { status: 200, headers: { "content-type": url.endsWith(".xml") ? "application/xml" : "application/json" } });
  }) as typeof fetch;
}

describe("scholarly lookups (recorded fixtures)", () => {
  it("picks the namesake at the right university and reads the move from OpenAlex and ORCID", async () => {
    const lookup = createScholarLookup({
      now: () => NOW,
      fetchImpl: recorded([
        [/api\.openalex\.org\/authors\?search=/, "openalex-authors-moreau.json"],
        [/api\.openalex\.org\/works\?filter=author\.id:A5000000001/, "openalex-works-moreau.json"],
        [/pub\.orcid\.org\/v3\.0\/0000-0002-1825-0097\/employments/, "orcid-employments-moreau.json"],
      ]),
    });
    const r = await lookup({ name: "Dr. Lena Moreau", university: "Concordia University" });
    expect(r?.ids).toMatchObject({ openalexId: "A5000000001", orcid: "0000-0002-1825-0097" });
    expect(r?.recentCount).toBe(3);
    expect(r?.works[1].coauthors).toEqual(["Sofia Rinaldi"]);
    const ubco = r!.affiliations.filter((a) => a.university.includes("Okanagan"));
    expect(ubco.some((a) => a.source === "openalex" && a.current && a.lastYear === 2025)).toBe(true);
    expect(r!.affiliations.some((a) => a.source === "orcid" && a.university === "Concordia University" && a.ended)).toBe(true);
  });

  it("refuses to guess between people who share a name", async () => {
    const lookup = createScholarLookup({
      now: () => NOW,
      fetchImpl: recorded([
        [/api\.openalex\.org\/authors/, "openalex-authors-moreau.json"],
        [/api\.semanticscholar\.org\/graph\/v1\/author\/search/, "s2-authors-chen.json"],
      ]),
    });
    expect(await lookup({ name: "Wei Chen", university: "University of Waterloo" })).toBeNull();
  });

  it("parses DBLP person pages and ORCID employments", () => {
    const works = parseDblpPerson(fixture("dblp-person.xml"), "Omar Haddad");
    expect(works.map((w) => [w.title, w.year, w.venue])).toEqual([
      ["Lightweight intrusion detection for constrained IoT networks", 2025, "IEEE Internet Things J."],
      ["Old work on firewalls", 2019, "CCS"],
    ]);
    expect(works[0].coauthors).toEqual(["Lena Moreau"]);
    const jobs = parseOrcidEmployments(JSON.parse(fixture("orcid-employments-moreau.json")), "0000-0002-1825-0097");
    expect(jobs.map((j) => [j.university, j.current, j.firstYear, j.lastYear])).toEqual([
      ["University of British Columbia Okanagan", true, 2024, null],
      ["Concordia University", false, 2019, 2024],
    ]);
  });
});
