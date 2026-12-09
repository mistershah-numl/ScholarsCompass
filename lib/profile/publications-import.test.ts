import { describe, expect, it } from "vitest";
import { mapWorkType, normaliseDoi, normaliseOrcid, parseCrossref, parseOrcidWorks } from "./publications-import";

describe("publication import", () => {
  it("normalises identifiers", () => {
    expect(normaliseOrcid("https://orcid.org/0000-0002-1825-009x")).toBe("0000-0002-1825-009X");
    expect(normaliseOrcid("1234")).toBeNull();
    expect(normaliseDoi("https://doi.org/10.1145/3292500.3330701")).toBe("10.1145/3292500.3330701");
    expect(normaliseDoi("doi: 10.1000/xyz123")).toBe("10.1000/xyz123");
    expect(normaliseDoi("not a doi")).toBeNull();
  });

  it("maps work types", () => {
    expect(mapWorkType("journal-article")).toBe("journal");
    expect(mapWorkType("CONFERENCE_PAPER")).toBe("conference");
    expect(mapWorkType("posted-content")).toBe("preprint");
    expect(mapWorkType("dissertation-thesis")).toBe("thesis");
    expect(mapWorkType(undefined)).toBe("other");
  });

  it("parses ORCID works and Crossref records", () => {
    const works = parseOrcidWorks({
      group: [
        { "work-summary": [{ title: { title: { value: "Intrusion detection for IoT" } }, type: "journal-article", "publication-date": { year: { value: "2025" } }, "journal-title": { value: "IEEE IoT Journal" }, "external-ids": { "external-id": [{ "external-id-type": "doi", "external-id-value": "10.1/abc" }] } }] },
        { "work-summary": [{ title: { title: { value: "" } } }] },
      ],
    });
    expect(works).toEqual([{ type: "journal", title: "Intrusion detection for IoT", authors: "", venue: "IEEE IoT Journal", year: "2025", url: "https://doi.org/10.1/abc", status: "published" }]);
    const one = parseCrossref({ message: { title: ["On engines"], author: [{ given: "Ada", family: "Lovelace" }], "container-title": ["Notes"], issued: { "date-parts": [[1843]] }, type: "journal-article", DOI: "10.1/x" } });
    expect(one).toMatchObject({ title: "On engines", authors: "Ada Lovelace", year: "1843", url: "https://doi.org/10.1/x", type: "journal" });
    expect(parseCrossref({})).toBeNull();
  });
});
