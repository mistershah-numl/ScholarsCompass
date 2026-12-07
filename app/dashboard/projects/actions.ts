"use server";

import { z } from "zod";
import { featureAllowed, featureOffMessage } from "@/lib/access/features";
import { AiUnavailableError } from "@/lib/ai/client";
import { requireUser } from "@/lib/auth/guards";
import { CreditError } from "@/lib/credits";
import { fail, ok, zodFieldErrors, type ActionResult } from "@/lib/forms/result";
import { ProjectError, createProject, deleteProject, projectAssist, updateProject } from "@/lib/projects";
import { projectSchema } from "@/lib/projects/schemas";
import { LIMITS, rateLimit, retryMessage } from "@/lib/rate-limit";

const uuid = z.string().uuid();

function failure(error: unknown): ActionResult<never> {
  if (error instanceof ProjectError || error instanceof CreditError) return fail(error.message);
  if (error instanceof AiUnavailableError) return fail(error.userMessage);
  throw error;
}

export async function createProjectAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  const ctx = await requireUser();
  const parsed = projectSchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  const p = await createProject(ctx.user.id, parsed.data);
  return ok({ id: p.id }, "Project added.");
}

export async function updateProjectAction(id: string, input: unknown): Promise<ActionResult<{ id: string }>> {
  const ctx = await requireUser();
  if (!uuid.safeParse(id).success) return fail("Not found.");
  const parsed = projectSchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  try {
    await updateProject(ctx.user.id, id, parsed.data);
    return ok({ id }, "Saved.");
  } catch (error) {
    return failure(error);
  }
}

export async function deleteProjectAction(id: string): Promise<ActionResult> {
  const ctx = await requireUser();
  if (!uuid.safeParse(id).success) return fail("Not found.");
  await deleteProject(ctx.user.id, id);
  return ok(undefined, "Project deleted.");
}

export async function projectAssistAction(id: string, kind: "bullets" | "summary" | "tags", draft: unknown): Promise<ActionResult<{ bullets: string[]; summary: string; tags: string[] }>> {
  const ctx = await requireUser();
  if (!uuid.safeParse(id).success || !["bullets", "summary", "tags"].includes(kind)) return fail("Not found.");
  if (!featureAllowed(ctx.settings.featureFlags, "cv_tailoring", ctx.isAdmin)) return fail(featureOffMessage(ctx.settings.featureFlags, "cv_tailoring"));
  const limit = await rateLimit("draft", ctx.user.id, LIMITS.draft);
  if (!limit.ok) return fail(retryMessage(limit));
  const parsed = projectSchema.partial().safeParse(draft ?? {});
  try {
    return ok(await projectAssist(ctx.user.id, id, kind, parsed.success ? parsed.data : undefined));
  } catch (error) {
    return failure(error);
  }
}
