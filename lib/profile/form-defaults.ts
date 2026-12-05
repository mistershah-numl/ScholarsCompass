import type { profiles } from "@/lib/db/schema/profile";
import type { AboutInput, BackgroundInput, EducationInput, ExperienceInput, GoalsInput } from "./schemas";

type Profile = typeof profiles.$inferSelect;

/** Turn a stored profile into plain form defaults (server → client props). */
export function profileFormDefaults(p: Profile, fallback: { timezone: string; currency: string }) {
  const about: AboutInput = {
    preferredName: p.preferredName ?? "",
    citizenships: p.citizenships,
    residenceCountry: p.residenceCountry ?? "",
    city: p.city ?? "",
    timezone: p.timezone ?? fallback.timezone,
    languages: p.languages as AboutInput["languages"],
    dateOfBirth: p.dateOfBirth ?? "",
  };
  const education: EducationInput = {
    currentStatus: (p.currentStatus ?? "") as EducationInput["currentStatus"],
    education: p.education as EducationInput["education"],
    testScores: p.testScores as EducationInput["testScores"],
  };
  const goals: GoalsInput = {
    degreeTypes: p.degreeTypes as GoalsInput["degreeTypes"],
    topics: p.topics,
    targetCountries: p.targetCountries,
    preferredPlaces: p.preferredPlaces,
    intakes: p.intakes,
    fundingRequirement: (p.fundingRequirement ?? "") as GoalsInput["fundingRequirement"],
    budgetAmount: p.budgetAmount ?? "",
    budgetCurrency: p.budgetCurrency ?? fallback.currency,
    studyLanguages: p.studyLanguages.length ? p.studyLanguages : ["English"],
    thesisPreference: (p.thesisPreference ?? "either") as GoalsInput["thesisPreference"],
  };
  const experience: ExperienceInput = {
    skills: p.skills as ExperienceInput["skills"],
    researchInterests: p.researchInterests ?? "",
    links: {
      linkedin: p.links.linkedin ?? "",
      github: p.links.github ?? "",
      scholar: p.links.scholar ?? "",
      orcid: p.links.orcid ?? "",
      website: p.links.website ?? "",
    },
    autoRecommendations: p.preferences.autoRecommendations ?? false,
    emailNotifications: p.preferences.emailNotifications ?? false,
  };
  const background: BackgroundInput = {
    experiences: p.experiences,
    publications: p.publications as BackgroundInput["publications"],
    awards: p.awards,
  };
  return { about, education, goals, experience, background };
}

export type ProfileFormDefaults = ReturnType<typeof profileFormDefaults>;
