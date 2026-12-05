import "server-only";
import { eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { profiles, type ProfilePreferences } from "@/lib/db/schema";
import type { z } from "zod";
import type { aboutSchema, backgroundSchema, educationSchema, experienceSchema, goalsSchema } from "./schemas";

export type Profile = typeof profiles.$inferSelect;

/** The user's profile, or an unsaved blank one (nothing is invented). */
export async function getProfile(userId: string): Promise<Profile> {
  const [row] = await db.select().from(profiles).where(eq(profiles.userId, userId)).limit(1);
  if (row) return row;
  const now = new Date();
  return {
    userId,
    preferredName: null,
    citizenships: [],
    residenceCountry: null,
    city: null,
    timezone: null,
    languages: [],
    dateOfBirth: null,
    currentStatus: null,
    education: [],
    testScores: [],
    degreeTypes: [],
    topics: [],
    targetCountries: [],
    preferredPlaces: [],
    intakes: [],
    fundingRequirement: null,
    budgetAmount: null,
    budgetCurrency: null,
    studyLanguages: [],
    thesisPreference: null,
    skills: [],
    researchInterests: null,
    links: {},
    experiences: [],
    publications: [],
    awards: [],
    preferences: {},
    onboardingStep: 1,
    onboardedAt: null,
    createdAt: now,
    updatedAt: now,
  };
}

type Patch = Partial<Omit<typeof profiles.$inferInsert, "userId">>;

async function upsert(userId: string, patch: Patch): Promise<void> {
  const values = { ...patch, updatedAt: new Date() };
  await db.insert(profiles).values({ userId, ...values }).onConflictDoUpdate({ target: profiles.userId, set: values });
}

const blank = (v: string) => (v.trim() === "" ? null : v.trim());

export function aboutPatch(d: z.output<typeof aboutSchema>): Patch {
  return {
    preferredName: blank(d.preferredName),
    citizenships: d.citizenships,
    residenceCountry: d.residenceCountry,
    city: blank(d.city),
    timezone: d.timezone,
    languages: d.languages,
    dateOfBirth: d.dateOfBirth || null,
  };
}
export function educationPatch(d: z.output<typeof educationSchema>): Patch {
  return { currentStatus: d.currentStatus, education: d.education, testScores: d.testScores };
}
export function goalsPatch(d: z.output<typeof goalsSchema>): Patch {
  return {
    degreeTypes: d.degreeTypes,
    topics: d.topics,
    targetCountries: d.targetCountries,
    preferredPlaces: d.preferredPlaces,
    intakes: d.intakes,
    fundingRequirement: d.fundingRequirement,
    budgetAmount: d.budgetAmount,
    budgetCurrency: d.budgetCurrency,
    studyLanguages: d.studyLanguages,
    thesisPreference: d.thesisPreference,
  };
}
export function experiencePatch(d: z.output<typeof experienceSchema>, current: ProfilePreferences): Patch {
  const links = Object.fromEntries(Object.entries(d.links).filter(([, v]) => v));
  return {
    skills: d.skills,
    researchInterests: blank(d.researchInterests),
    links,
    preferences: { ...current, autoRecommendations: d.autoRecommendations, emailNotifications: d.emailNotifications },
  };
}
export function backgroundPatch(d: z.output<typeof backgroundSchema>): Patch {
  return { experiences: d.experiences, publications: d.publications, awards: d.awards };
}

/**
 * Save an onboarding step and advance. The step only moves forward, so going back and
 * saving an earlier step never loses later progress. Step 4 finishes onboarding.
 */
export async function saveOnboardingStep(userId: string, step: 1 | 2 | 3 | 4, patch: Patch): Promise<void> {
  const next = step + 1;
  await db.transaction(async (tx) => {
    const values = { ...patch, updatedAt: new Date() };
    await tx.insert(profiles).values({ userId, ...values }).onConflictDoUpdate({ target: profiles.userId, set: values });
    await tx
      .update(profiles)
      .set({
        onboardingStep: sql`greatest(${profiles.onboardingStep}, ${next})`,
        ...(step === 4 ? { onboardedAt: sql`coalesce(${profiles.onboardedAt}, now())` } : {}),
      })
      .where(eq(profiles.userId, userId));
  });
}

export async function saveProfile(userId: string, patch: Patch): Promise<void> {
  await upsert(userId, patch);
}

export async function savePreferences(userId: string, prefs: Partial<ProfilePreferences>): Promise<void> {
  const current = (await getProfile(userId)).preferences;
  await upsert(userId, { preferences: { ...current, ...prefs } });
}

/** Completeness 0–100 and the most useful missing items (SPEC §D.2). */
export function profileCompleteness(p: Profile): { percent: number; missing: string[] } {
  const checks: [boolean, string][] = [
    [p.citizenships.length > 0 && Boolean(p.residenceCountry), "citizenship and residence"],
    [p.education.length > 0 || p.currentStatus === "high_school", "a degree"],
    [p.testScores.length > 0, "a language test score"],
    [p.degreeTypes.length > 0 && p.targetCountries.length > 0, "target degrees and countries"],
    [p.topics.length >= 3, "at least 3 topics"],
    [p.skills.length >= 5, "at least 5 skills"],
    [Boolean(p.researchInterests && p.researchInterests.length >= 200), "a research interests statement (200+ characters)"],
    [p.experiences.length > 0, "experience"],
    [p.publications.length > 0, "publications"],
    [Object.keys(p.links).length > 0, "a link (GitHub, LinkedIn, ORCID…)"],
  ];
  const done = checks.filter(([ok]) => ok).length;
  return { percent: Math.round((done / checks.length) * 100), missing: checks.filter(([ok]) => !ok).map(([, label]) => label) };
}
