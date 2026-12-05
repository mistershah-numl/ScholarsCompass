/** Client-safe profile constants (SPEC §D). */

export const CURRENT_STATUSES = [
  "high_school",
  "undergraduate_student",
  "undergraduate_graduate",
  "masters_student",
  "masters_graduate",
  "phd_student",
  "professional",
  "other",
] as const;
export type CurrentStatus = (typeof CURRENT_STATUSES)[number];
export const CURRENT_STATUS_LABELS: Record<CurrentStatus, string> = {
  high_school: "High-school student",
  undergraduate_student: "Undergraduate student",
  undergraduate_graduate: "Bachelor's graduate",
  masters_student: "Master's student",
  masters_graduate: "Master's graduate",
  phd_student: "PhD student",
  professional: "Working professional",
  other: "Other",
};

export const DEGREE_LEVELS = ["bachelor", "master", "phd", "diploma", "other"] as const;
export type DegreeLevel = (typeof DEGREE_LEVELS)[number];
export const DEGREE_LEVEL_LABELS: Record<DegreeLevel, string> = {
  bachelor: "Bachelor's",
  master: "Master's",
  phd: "PhD",
  diploma: "Diploma / certificate",
  other: "Other",
};

export const GPA_SCALES = ["4", "5", "10", "20", "100", "percent"] as const;
export type GpaScale = (typeof GPA_SCALES)[number];
export const GPA_SCALE_LABELS: Record<GpaScale, string> = {
  "4": "out of 4",
  "5": "out of 5",
  "10": "out of 10",
  "20": "out of 20",
  "100": "out of 100",
  percent: "percent",
};

export const TESTS = [
  "IELTS",
  "TOEFL iBT",
  "PTE",
  "Duolingo",
  "TEF",
  "TCF",
  "DELF/DALF",
  "TestDaF",
  "Goethe",
  "GRE",
  "GMAT",
  "Other",
] as const;
export type TestName = (typeof TESTS)[number];

export const LANGUAGE_LEVELS = ["native", "fluent", "professional", "basic"] as const;
export type LanguageLevel = (typeof LANGUAGE_LEVELS)[number];

export const DEGREE_TYPES = [
  "research_masters",
  "course_masters",
  "phd",
  "postdoc",
  "research_internship",
  "summer_school",
  "exchange",
  "scholarship_only",
] as const;
export type DegreeType = (typeof DEGREE_TYPES)[number];
export const DEGREE_TYPE_LABELS: Record<DegreeType, string> = {
  research_masters: "Research master's (MSc thesis, MASc, MRes)",
  course_masters: "Course-based master's (MEng, MSc)",
  phd: "PhD",
  postdoc: "Postdoc",
  research_internship: "Research internship",
  summer_school: "Summer school",
  exchange: "Exchange",
  scholarship_only: "Scholarship only",
};

export const FUNDING_REQUIREMENTS = ["full_only", "partial_ok", "self_funded_ok"] as const;
export type FundingRequirement = (typeof FUNDING_REQUIREMENTS)[number];
export const FUNDING_LABELS: Record<FundingRequirement, string> = {
  full_only: "Fully funded only",
  partial_ok: "Partial funding is fine",
  self_funded_ok: "Self-funded is fine",
};

export const THESIS_PREFERENCES = ["thesis", "course", "either"] as const;
export type ThesisPreference = (typeof THESIS_PREFERENCES)[number];
export const THESIS_LABELS: Record<ThesisPreference, string> = { thesis: "Thesis-based", course: "Course-based", either: "Either" };

export const SKILL_LEVELS = ["familiar", "proficient", "expert"] as const;
export type SkillLevel = (typeof SKILL_LEVELS)[number];

export const PUBLICATION_TYPES = ["journal", "conference", "preprint", "thesis", "patent", "other"] as const;
export const PUBLICATION_STATUSES = ["published", "accepted", "under_review"] as const;

export const LINK_KEYS = ["linkedin", "github", "scholar", "orcid", "website"] as const;
export type LinkKey = (typeof LINK_KEYS)[number];
export const LINK_LABELS: Record<LinkKey, string> = {
  linkedin: "LinkedIn",
  github: "GitHub",
  scholar: "Google Scholar",
  orcid: "ORCID",
  website: "Personal website",
};

export const REMINDER_OFFSETS = [30, 14, 7, 3, 1] as const;
export const THEMES = ["system", "light", "dark"] as const;
export type Theme = (typeof THEMES)[number];

export const ONBOARDING_STEPS = [
  { step: 1, title: "About you" },
  { step: 2, title: "Education" },
  { step: 3, title: "Goals" },
  { step: 4, title: "Experience and preferences" },
] as const;

/** Sidebar collapsed cookie (read on the server to avoid a layout jump). */
export const SIDEBAR_COOKIE = "sc_sidebar";
