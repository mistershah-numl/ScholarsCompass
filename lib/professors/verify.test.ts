import { describe, expect, it } from "vitest";
import type { AffiliationClaim } from "@/lib/scholar";
import { activityFrom, classifyEmails, decideAffiliation, hostMatchesUniversity, isOfficialPage, professorFit, type Sighting } from "./verify";

const notAggregator = () => false;
const sighting = (s: Partial<Sighting> & Pick<Sighting, "university" | "url">): Sighting => ({ country: "CA", official: true, joinedYear: null, movedFrom: null, emails: [], ...s });
const claim = (c: Partial<AffiliationClaim> & Pick<AffiliationClaim, "university">): AffiliationClaim => ({
  country: "CA",
  firstYear: null,
  lastYear: null,
  current: false,
  ended: false,
  source: "openalex",
  url: null,
  ...c,
});

describe("official pages", () => {
  it("recognises a university's own hosts", () => {
    expect(hostMatchesUniversity("ok.ubc.ca", "UBC Okanagan")).toBe(true);
    expect(hostMatchesUniversity("www.concordia.ca", "Concordia University")).toBe(true);
    expect(hostMatchesUniversity("www.uqac.ca", "Université du Québec à Chicoutimi")).toBe(true);
    expect(hostMatchesUniversity("www.mcgill.ca", "Concordia University")).toBe(false);
    expect(isOfficialPage("https://cs.example.edu/people/x", "Anything", notAggregator)).toBe(true);
    expect(isOfficialPage("https://someone.github.io/", "Concordia University", notAggregator)).toBe(false);
  });
});

describe("affiliation decisions", () => {
  const concordia = sighting({ university: "Concordia University", url: "https://www.concordia.ca/faculty/lena-moreau.html", emails: ["lena.moreau@concordia.ca"] });

  it("a moved professor is shown at the new university, confirmed by its official page", () => {
    const ubco = sighting({ university: "University of British Columbia Okanagan", url: "https://cmps.ok.ubc.ca/about/contact/lena-moreau/", joinedYear: 2024, emails: ["Lena.Moreau@ubc.ca"] });
    const d = decideAffiliation({
      discovered: concordia,
      sightings: [ubco],
      claims: [
        claim({ university: "Concordia University", firstYear: 2019, lastYear: 2023 }),
        claim({ university: "University of British Columbia Okanagan", firstYear: 2024, lastYear: 2025, current: true }),
      ],
    });
    expect(d).toMatchObject({ status: "confirmed", university: "University of British Columbia Okanagan", movedFrom: "Concordia University" });
    if (d.status !== "confirmed") throw new Error();
    const emails = classifyEmails(["Lena.Moreau@ubc.ca", "lena.moreau@concordia.ca", "lmoreau@ubc.ca"], d, [concordia, ubco]);
    expect(emails).toEqual([
      { email: "Lena.Moreau@ubc.ca", state: "verified", sourceUrl: ubco.url },
      { email: "lena.moreau@concordia.ca", state: "outdated", sourceUrl: concordia.url },
    ]);
  });

  it("a move without an official page at the new university is not shown", () => {
    const d = decideAffiliation({
      discovered: concordia,
      sightings: [],
      claims: [claim({ university: "Concordia University", ended: true, source: "orcid", lastYear: 2024 }), claim({ university: "Queen's University", current: true, source: "orcid", firstYear: 2024 })],
    });
    expect(d).toMatchObject({ status: "moved_unverifiable", to: "Queen's University" });
  });

  it("stays at the official page's university when nothing says otherwise", () => {
    const d = decideAffiliation({ discovered: concordia, sightings: [], claims: [claim({ university: "Concordia University", lastYear: 2025, current: true })] });
    expect(d).toMatchObject({ status: "confirmed", university: "Concordia University", movedFrom: null });
  });

  it("a professor seen only on a non-official page is unverifiable", () => {
    const d = decideAffiliation({ discovered: sighting({ university: "Concordia University", url: "https://someone.github.io", official: false }), sightings: [], claims: [] });
    expect(d.status).toBe("unverifiable");
  });
});

describe("fit", () => {
  const profile = { topics: ["IoT security", "Blockchain"], skills: [{ name: "Python" }] };
  it("grades A for strong overlap with a recruiting signal, citing real evidence", () => {
    const f = professorFit(
      profile,
      { researchAreas: ["IoT security", "Blockchain"], summary: null, workTitles: [], scholarTopics: [], recruitingQuote: "I am recruiting MSc students.", activity: "active", emeritus: false },
      null,
    );
    expect(f.grade).toBe("A");
    expect(f.why).toContain("IoT security");
    expect(f.why).toContain("I am recruiting MSc students.");
  });
  it("caps emeritus or inactive professors at C", () => {
    const f = professorFit(profile, { researchAreas: ["IoT security", "Blockchain"], summary: null, workTitles: [], scholarTopics: [], recruitingQuote: "Recruiting", activity: "none", emeritus: true }, 0.9);
    expect(f.grade).toBe("C");
    expect(activityFrom(0, false)).toBe("none");
    expect(activityFrom(5, false)).toBe("active");
  });
});
