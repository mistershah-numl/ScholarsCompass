"use server";

import type { PublicationEntry } from "@/lib/db/schema";
import { LIMITS, rateLimit, retryMessage } from "@/lib/rate-limit";
import { PublicationImportError, importFromDoi, importFromOrcid } from "@/lib/profile/publications-import";

import { recordAudit } from "@/lib/audit";
import { auditActor, requireUser, type AuthContext } from "@/lib/auth/guards";
import { fail, ok, zodFieldErrors, type ActionResult } from "@/lib/forms/result";
import {
  aboutPatch,
  backgroundPatch,
  educationPatch,
  experiencePatch,
  getProfile,
  goalsPatch,
  saveOnboardingStep,
  saveProfile,
} from "@/lib/profile";
import { aboutSchema, backgroundSchema, educationSchema, experienceSchema, goalsSchema } from "@/lib/profile/schemas";
import { getRequestMeta } from "@/lib/request";

/** "onboarding" advances the wizard; "profile" just saves the section. */
type Mode = "onboarding" | "profile";

const CHECK = "Check the highlighted fields.";

async function persist(ctx: AuthContext, mode: Mode, step: 1 | 2 | 3 | 4, patch: Parameters<typeof saveProfile>[1]) {
  if (mode === "onboarding") {
    await saveOnboardingStep(ctx.user.id, step, patch);
    if (step === 4) await recordAudit({ actor: auditActor(ctx), action: "profile.onboarded", targetType: "user", targetId: ctx.user.id, ...(await getRequestMeta()) });
  } else {
    await saveProfile(ctx.user.id, patch);
  }
}

const isMode = (m: unknown): m is Mode => m === "onboarding" || m === "profile";

export async function saveAboutAction(input: unknown, mode: Mode): Promise<ActionResult> {
  const ctx = await requireUser({ next: "/onboarding" });
  if (!isMode(mode)) return fail("Unknown form.");
  const parsed = aboutSchema.safeParse(input);
  if (!parsed.success) return fail(CHECK, zodFieldErrors(parsed.error.issues));
  await persist(ctx, mode, 1, aboutPatch(parsed.data));
  return ok(undefined, "Saved.");
}

export async function saveEducationAction(input: unknown, mode: Mode): Promise<ActionResult> {
  const ctx = await requireUser({ next: "/onboarding" });
  if (!isMode(mode)) return fail("Unknown form.");
  const parsed = educationSchema.safeParse(input);
  if (!parsed.success) return fail(CHECK, zodFieldErrors(parsed.error.issues));
  await persist(ctx, mode, 2, educationPatch(parsed.data));
  return ok(undefined, "Saved.");
}

export async function saveGoalsAction(input: unknown, mode: Mode): Promise<ActionResult> {
  const ctx = await requireUser({ next: "/onboarding" });
  if (!isMode(mode)) return fail("Unknown form.");
  const parsed = goalsSchema.safeParse(input);
  if (!parsed.success) return fail(CHECK, zodFieldErrors(parsed.error.issues));
  await persist(ctx, mode, 3, goalsPatch(parsed.data));
  return ok(undefined, "Saved.");
}

export async function saveExperienceAction(input: unknown, mode: Mode): Promise<ActionResult> {
  const ctx = await requireUser({ next: "/onboarding" });
  if (!isMode(mode)) return fail("Unknown form.");
  const parsed = experienceSchema.safeParse(input);
  if (!parsed.success) return fail(CHECK, zodFieldErrors(parsed.error.issues));
  const current = (await getProfile(ctx.user.id)).preferences;
  await persist(ctx, mode, 4, experiencePatch(parsed.data, current));
  return ok(undefined, "Saved.");
}

export async function saveBackgroundAction(input: unknown): Promise<ActionResult> {
  const ctx = await requireUser({ next: "/dashboard/profile" });
  const parsed = backgroundSchema.safeParse(input);
  if (!parsed.success) return fail(CHECK, zodFieldErrors(parsed.error.issues));
  await saveProfile(ctx.user.id, backgroundPatch(parsed.data));
  return ok(undefined, "Saved.");
}

/** Look up publications by ORCID iD or DOI for the user to review (SPEC §D.2). Nothing is saved here. */
export async function lookupPublicationsAction(source: "orcid" | "doi", value: string): Promise<ActionResult<PublicationEntry[]>> {
  const ctx = await requireUser({ next: "/dashboard/profile" });
  const limit = await rateLimit("fetchDetails", ctx.user.id, LIMITS.fetchDetails);
  if (!limit.ok) return fail(retryMessage(limit));
  try {
    const list = source === "orcid" ? await importFromOrcid(String(value ?? "")) : await importFromDoi(String(value ?? ""));
    return list.length ? ok(list) : fail("No publications were found.");
  } catch (error) {
    if (error instanceof PublicationImportError) return fail(error.message);
    return fail("The lookup failed. Try again later.");
  }
}
