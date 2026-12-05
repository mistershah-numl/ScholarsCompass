import { describe, expect, it } from "vitest";
import { aboutSchema, educationSchema, experienceSchema, goalsSchema, notificationPrefsSchema } from "./schemas";

const about = { preferredName: "", citizenships: ["PK"], residenceCountry: "CA", city: "", timezone: "America/Toronto", languages: [], dateOfBirth: "" };
const degree = { level: "bachelor", field: "Computer Science", institution: "NUML", country: "PK", start: "2019-09", end: "2023-06", gpa: "3.6", gpaScale: "4", honours: "", thesisTitle: "", supervisor: "" };

describe("profile schemas", () => {
  it("accepts a valid step 1 and rejects unknown countries and time zones", () => {
    expect(aboutSchema.safeParse(about).success).toBe(true);
    expect(aboutSchema.safeParse({ ...about, citizenships: ["XX"] }).success).toBe(false);
    expect(aboutSchema.safeParse({ ...about, citizenships: [] }).success).toBe(false);
    expect(aboutSchema.safeParse({ ...about, timezone: "Mars/Olympus" }).success).toBe(false);
    expect(aboutSchema.safeParse({ ...about, dateOfBirth: "2999-01-01" }).success).toBe(false);
  });

  it("dedupes citizenships", () => {
    expect(aboutSchema.parse({ ...about, citizenships: ["PK", "PK"] }).citizenships).toEqual(["PK"]);
  });

  it("requires a degree unless in high school, and checks GPA against its scale", () => {
    expect(educationSchema.safeParse({ currentStatus: "masters_student", education: [], testScores: [] }).success).toBe(false);
    expect(educationSchema.safeParse({ currentStatus: "high_school", education: [], testScores: [] }).success).toBe(true);
    expect(educationSchema.safeParse({ currentStatus: "undergraduate_graduate", education: [degree], testScores: [] }).success).toBe(true);
    expect(educationSchema.safeParse({ currentStatus: "undergraduate_graduate", education: [{ ...degree, gpa: "4.3" }], testScores: [] }).success).toBe(false);
    expect(educationSchema.safeParse({ currentStatus: "undergraduate_graduate", education: [{ ...degree, end: "2018-01" }], testScores: [] }).success).toBe(false);
  });

  it("requires goals and turns an empty budget into null", () => {
    const goals = {
      degreeTypes: ["research_masters"],
      topics: ["IoT security"],
      targetCountries: ["CA"],
      preferredPlaces: [],
      intakes: [],
      fundingRequirement: "full_only",
      budgetAmount: "",
      budgetCurrency: "CAD",
      studyLanguages: ["English"],
      thesisPreference: "thesis",
    };
    const parsed = goalsSchema.parse(goals);
    expect(parsed.budgetAmount).toBeNull();
    expect(goalsSchema.safeParse({ ...goals, topics: [] }).success).toBe(false);
    expect(goalsSchema.safeParse({ ...goals, degreeTypes: [] }).success).toBe(false);
  });

  it("accepts only http(s) links", () => {
    const base = { skills: [], researchInterests: "", autoRecommendations: false, emailNotifications: false };
    const links = { linkedin: "", github: "https://github.com/x", scholar: "", orcid: "", website: "" };
    expect(experienceSchema.safeParse({ ...base, links }).success).toBe(true);
    expect(experienceSchema.safeParse({ ...base, links: { ...links, website: "javascript:alert(1)" } }).success).toBe(false);
  });

  it("only allows known reminder offsets", () => {
    const base = { followUpDays: 14, emailNotifications: false, autoRecommendations: false, autoRecommendationDailyCredits: 2 };
    expect(notificationPrefsSchema.parse({ ...base, reminderOffsets: ["7", "14", "7"] }).reminderOffsets).toEqual([14, 7]);
    expect(notificationPrefsSchema.safeParse({ ...base, reminderOffsets: ["5"] }).success).toBe(false);
  });
});
