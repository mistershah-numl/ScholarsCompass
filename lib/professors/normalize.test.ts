import { describe, expect, it } from "vitest";
import { namesMatch, normalizeName, professorDedupKey, sameUniversity } from "./normalize";

describe("professor normalisation", () => {
  it("strips honorifics and accents", () => {
    expect(normalizeName("Prof. Dr. Hélène Côté, PhD")).toBe("helene cote");
  });
  it("matches universities written differently", () => {
    expect(sameUniversity("UBC Okanagan", "University of British Columbia Okanagan")).toBe(true);
    expect(sameUniversity("Concordia", "Concordia University")).toBe(true);
    expect(sameUniversity("Université du Québec à Chicoutimi", "Universite du Quebec a Chicoutimi")).toBe(true);
    expect(sameUniversity("UBC Okanagan", "University of British Columbia")).toBe(false);
    expect(sameUniversity("Concordia University", "McGill University")).toBe(false);
    expect(sameUniversity("University of Toronto", "Toronto Metropolitan University")).toBe(false);
  });
  it("matches names with initials but not different people", () => {
    expect(namesMatch("Lena Moreau", "L. Moreau")).toBe(true);
    expect(namesMatch("Dr. Lena Moreau", "Lena Moreau")).toBe(true);
    expect(namesMatch("Lena Moreau", "Paul Moreau")).toBe(false);
    expect(namesMatch("Lena Moreau", "Lena Martin")).toBe(false);
  });
  it("builds the same key for the same person and university", () => {
    expect(professorDedupKey("Prof. Lena Moreau", "Concordia University")).toBe(professorDedupKey("Lena Moreau", "Concordia University"));
  });
});
