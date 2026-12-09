import { sql } from "drizzle-orm";
import { check, date, jsonb, numeric, pgTable, smallint, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./auth";

/** Shapes of the profile's list fields; validated by lib/profile/schemas.ts before every write. */
export type LanguageEntry = { language: string; level: string };
export type EducationEntry = {
  level: string;
  field: string;
  institution: string;
  country: string;
  start: string;
  end: string;
  gpa: string;
  gpaScale: string;
  honours: string;
  thesisTitle: string;
  supervisor: string;
};
export type TestScoreEntry = { test: string; overall: string; sections: string; testDate: string };
export type SkillEntry = { name: string; level: string };
export type ExperienceEntry = { title: string; organisation: string; location: string; start: string; end: string; current: boolean; description: string };
export type PublicationEntry = { type: string; title: string; authors: string; venue: string; year: string; url: string; status: string };
export type AwardEntry = { name: string; issuer: string; year: string; amount: string };
export type ProfileLinks = Partial<Record<"linkedin" | "github" | "scholar" | "orcid" | "website", string>>;
export type ProfilePreferences = {
  autoRecommendations?: boolean;
  autoRecommendationDailyCredits?: number;
  reminderOffsets?: number[];
  followUpDays?: number;
  emailNotifications?: boolean;
  theme?: "system" | "light" | "dark";
  sidebarCollapsed?: boolean;
  /** Auto-recommendations (SPEC §N.4). */
  autoRecommendationKinds?: "opportunities" | "professors" | "both";
  autoRecommendationSlots?: "morning" | "evening" | "both";
  autoRecommendationHint?: string;
  /** Why auto-recommendations paused itself; cleared when the user resumes. */
  autoRecommendationsPaused?: string | null;
  /** Application workspace divider, percent of the left pane (SPEC §L.1). */
  workspaceSplit?: number;
};

/**
 * One row per user (SPEC §D). Small owned lists (education, tests, skills, experience,
 * publications, awards) are validated jsonb arrays saved atomically with their section.
 */
export const profiles = pgTable(
  "profiles",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    // Step 1: about you
    preferredName: text("preferred_name"),
    citizenships: text("citizenships").array().notNull().default(sql`'{}'::text[]`),
    residenceCountry: text("residence_country"),
    city: text("city"),
    timezone: text("timezone"),
    languages: jsonb("languages").$type<LanguageEntry[]>().notNull().default([]),
    dateOfBirth: date("date_of_birth", { mode: "string" }),
    // Step 2: education
    currentStatus: text("current_status"),
    education: jsonb("education").$type<EducationEntry[]>().notNull().default([]),
    testScores: jsonb("test_scores").$type<TestScoreEntry[]>().notNull().default([]),
    // Step 3: goals
    degreeTypes: text("degree_types").array().notNull().default(sql`'{}'::text[]`),
    topics: text("topics").array().notNull().default(sql`'{}'::text[]`),
    targetCountries: text("target_countries").array().notNull().default(sql`'{}'::text[]`),
    preferredPlaces: text("preferred_places").array().notNull().default(sql`'{}'::text[]`),
    intakes: text("intakes").array().notNull().default(sql`'{}'::text[]`),
    fundingRequirement: text("funding_requirement"),
    budgetAmount: numeric("budget_amount", { precision: 14, scale: 2, mode: "number" }),
    budgetCurrency: text("budget_currency"),
    studyLanguages: text("study_languages").array().notNull().default(sql`'{}'::text[]`),
    thesisPreference: text("thesis_preference"),
    // Step 4: experience
    skills: jsonb("skills").$type<SkillEntry[]>().notNull().default([]),
    researchInterests: text("research_interests"),
    links: jsonb("links").$type<ProfileLinks>().notNull().default({}),
    // Profile page only
    experiences: jsonb("experiences").$type<ExperienceEntry[]>().notNull().default([]),
    publications: jsonb("publications").$type<PublicationEntry[]>().notNull().default([]),
    awards: jsonb("awards").$type<AwardEntry[]>().notNull().default([]),
    preferences: jsonb("preferences").$type<ProfilePreferences>().notNull().default({}),
    /** Next onboarding step to show (1–4); 5 once finished. */
    onboardingStep: smallint("onboarding_step").notNull().default(1),
    onboardedAt: timestamp("onboarded_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("profiles_onboarding_step", sql`${t.onboardingStep} between 1 and 5`),
    check("profiles_research_interests_length", sql`char_length(${t.researchInterests}) <= 1500`),
    check("profiles_budget_nonnegative", sql`${t.budgetAmount} is null or ${t.budgetAmount} >= 0`),
  ],
);

/** Pending email changes (SPEC §D.3). The id is the SHA-256 of the emailed token. */
export const emailChangeTokens = pgTable("email_change_tokens", {
  id: text("id").primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  newEmail: text("new_email").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
