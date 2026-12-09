import { z } from "zod";
import {
  CURRENT_STATUSES,
  DEGREE_LEVELS,
  DEGREE_TYPES,
  FUNDING_REQUIREMENTS,
  GPA_SCALES,
  LANGUAGE_LEVELS,
  PUBLICATION_STATUSES,
  PUBLICATION_TYPES,
  REMINDER_OFFSETS,
  SKILL_LEVELS,
  TESTS,
  THEMES,
  THESIS_PREFERENCES,
} from "./constants";
import { isCountryCode, isTimeZone } from "./reference";

/** Profile schemas shared by client forms and Server Actions (SPEC §D). */

const text = (max: number) => z.string().trim().max(max, `Use at most ${max} characters`);
const country = z.string().refine(isCountryCode, "Choose a country");
const optionalCountry = z.string().refine((v) => v === "" || isCountryCode(v), "Choose a country");
const yearMonth = z.string().refine((v) => v === "" || /^\d{4}-(0[1-9]|1[0-2])$/.test(v), "Use the month picker");
const isoDate = z.string().refine((v) => v === "" || (/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))), "Enter a valid date");
const tags = (max: number, each = 60) =>
  z
    .array(z.string().trim().min(1).max(each, `Each item: at most ${each} characters`))
    .max(max, `At most ${max} items`)
    .transform((v) => [...new Set(v)]);
const httpsUrl = z
  .string()
  .trim()
  .max(300)
  .refine((v) => {
    if (v === "") return true;
    try {
      const u = new URL(v);
      return u.protocol === "https:" || u.protocol === "http:";
    } catch {
      return false;
    }
  }, "Enter a full link starting with https://");

// --- Step 1 ------------------------------------------------------------------

export const languageEntrySchema = z.object({ language: text(40).min(1, "Enter a language"), level: z.enum(LANGUAGE_LEVELS) });

export const aboutSchema = z.object({
  preferredName: text(80),
  citizenships: z.array(country).min(1, "Add at least one citizenship").max(3, "At most 3").transform((v) => [...new Set(v)]),
  residenceCountry: country,
  city: text(80),
  timezone: z.string().refine(isTimeZone, "Choose a time zone"),
  languages: z.array(languageEntrySchema).max(10, "At most 10 languages"),
  dateOfBirth: isoDate.refine((v) => v === "" || (v >= "1900-01-01" && v <= new Date().toISOString().slice(0, 10)), "Enter a real date of birth"),
});
export type AboutInput = z.input<typeof aboutSchema>;

// --- Step 2 ------------------------------------------------------------------

const gpa = z.string().trim().refine((v) => v === "" || (/^\d{1,3}(\.\d{1,3})?$/.test(v) && Number(v) >= 0), "Enter a number, like 3.7");

export const educationEntrySchema = z
  .object({
    level: z.enum(DEGREE_LEVELS),
    field: text(120).min(1, "Enter the field of study"),
    institution: text(160).min(1, "Enter the institution"),
    country: optionalCountry,
    start: yearMonth,
    end: yearMonth,
    gpa,
    gpaScale: z.enum(GPA_SCALES),
    honours: text(120),
    thesisTitle: text(300),
    supervisor: text(120),
  })
  .refine((e) => !e.start || !e.end || e.start <= e.end, { message: "The end must be after the start", path: ["end"] })
  .refine((e) => !e.gpa || e.gpaScale === "percent" || Number(e.gpa) <= Number(e.gpaScale), { message: "Higher than the scale", path: ["gpa"] })
  .refine((e) => !e.gpa || e.gpaScale !== "percent" || Number(e.gpa) <= 100, { message: "At most 100%", path: ["gpa"] });

export const testScoreSchema = z.object({
  test: z.enum(TESTS),
  overall: text(12).min(1, "Enter the overall score"),
  sections: text(120),
  testDate: isoDate,
});

export const educationSchema = z
  .object({
    currentStatus: z.enum(CURRENT_STATUSES, { error: "Choose your current status" }),
    education: z.array(educationEntrySchema).max(10, "At most 10 degrees"),
    testScores: z.array(testScoreSchema).max(15, "At most 15 tests"),
  })
  .refine((v) => v.currentStatus === "high_school" || v.education.length > 0, { message: "Add at least one degree", path: ["education"] });
export type EducationInput = z.input<typeof educationSchema>;

// --- Step 3 ------------------------------------------------------------------

export const goalsSchema = z
  .object({
    degreeTypes: z.array(z.enum(DEGREE_TYPES)).min(1, "Choose at least one").transform((v) => [...new Set(v)]),
    topics: tags(15).refine((v) => v.length > 0, "Add at least one topic"),
    targetCountries: z.array(country).min(1, "Add at least one country").max(20, "At most 20").transform((v) => [...new Set(v)]),
    preferredPlaces: tags(20, 120),
    intakes: tags(6, 40),
    fundingRequirement: z.enum(FUNDING_REQUIREMENTS, { error: "Choose one" }),
    budgetAmount: z
      .union([z.number(), z.string()])
      .transform((v) => (v === "" ? null : Number(v)))
      .refine((v) => v === null || (Number.isFinite(v) && v >= 0 && v <= 10_000_000), "Enter an amount, or leave empty")
      .nullable(),
    budgetCurrency: z.string().regex(/^[A-Z]{3}$/, "Choose a currency"),
    studyLanguages: tags(6, 40).refine((v) => v.length > 0, "Add at least one language"),
    thesisPreference: z.enum(THESIS_PREFERENCES),
  });
export type GoalsInput = z.input<typeof goalsSchema>;

// --- Step 4 ------------------------------------------------------------------

export const skillSchema = z.object({ name: text(60).min(1, "Enter the skill"), level: z.enum(SKILL_LEVELS) });

export const experienceSchema = z.object({
  skills: z.array(skillSchema).max(50, "At most 50 skills"),
  researchInterests: text(1500),
  links: z.object({ linkedin: httpsUrl, github: httpsUrl, scholar: httpsUrl, orcid: httpsUrl, website: httpsUrl }),
  autoRecommendations: z.boolean(),
  emailNotifications: z.boolean(),
});
export type ExperienceInput = z.input<typeof experienceSchema>;

// --- Profile page only ---------------------------------------------------------

export const workEntrySchema = z
  .object({
    title: text(120).min(1, "Enter a title"),
    organisation: text(160).min(1, "Enter the organisation"),
    location: text(120),
    start: yearMonth,
    end: yearMonth,
    current: z.boolean(),
    description: text(2000),
  })
  .refine((e) => e.current || !e.start || !e.end || e.start <= e.end, { message: "The end must be after the start", path: ["end"] });

export const publicationSchema = z.object({
  type: z.enum(PUBLICATION_TYPES),
  title: text(300).min(1, "Enter the title"),
  authors: text(500),
  venue: text(200),
  year: z.string().refine((v) => v === "" || (/^\d{4}$/.test(v) && Number(v) >= 1950 && Number(v) <= 2100), "Enter a year"),
  url: httpsUrl,
  status: z.enum(PUBLICATION_STATUSES),
});

export const awardSchema = z.object({
  name: text(160).min(1, "Enter the award"),
  issuer: text(160),
  year: z.string().refine((v) => v === "" || /^\d{4}$/.test(v), "Enter a year"),
  amount: text(60),
});

export const backgroundSchema = z.object({
  experiences: z.array(workEntrySchema).max(30, "At most 30 entries"),
  publications: z.array(publicationSchema).max(100, "At most 100 publications"),
  awards: z.array(awardSchema).max(30, "At most 30 awards"),
});
export type BackgroundInput = z.input<typeof backgroundSchema>;

// --- Settings --------------------------------------------------------------------

export const notificationPrefsSchema = z.object({
  reminderOffsets: z
    .array(z.coerce.number().refine((n) => (REMINDER_OFFSETS as readonly number[]).includes(n), "Unknown reminder"))
    .max(5)
    .transform((v) => [...new Set(v)].sort((a, b) => b - a)),
  followUpDays: z.coerce.number().int().min(3, "At least 3 days").max(90, "At most 90 days"),
  emailNotifications: z.boolean(),
  autoRecommendations: z.boolean(),
  autoRecommendationDailyCredits: z.coerce.number().min(0, "Cannot be negative").max(100, "At most 100"),
  autoRecommendationKinds: z.enum(["opportunities", "professors", "both"]).default("both"),
  autoRecommendationSlots: z.enum(["morning", "evening", "both"]).default("both"),
  autoRecommendationHint: z.string().trim().max(300).default(""),
});
export type NotificationPrefsInput = z.input<typeof notificationPrefsSchema>;

export const appearanceSchema = z.object({ theme: z.enum(THEMES), sidebarCollapsed: z.boolean() });

export const nameSchema = z.object({ name: text(120).min(1, "Enter your name") });

export const emailChangeSchema = z.object({
  newEmail: z.string().trim().toLowerCase().email("Enter a valid email").max(254),
  password: z.string().min(1, "Enter your current password").max(200),
});

export const deleteAccountSchema = z.object({
  confirm: z.literal("DELETE", { error: "Type DELETE to confirm" }),
  password: z.string().max(200),
  code: z.string().trim().max(20),
});

export const STEP_SCHEMAS = { 1: aboutSchema, 2: educationSchema, 3: goalsSchema, 4: experienceSchema } as const;
export type OnboardingStep = keyof typeof STEP_SCHEMAS;
