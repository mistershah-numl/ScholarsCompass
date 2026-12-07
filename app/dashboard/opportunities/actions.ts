"use server";

import { eq } from "drizzle-orm";
import { resolveClient } from "@/lib/ai/client";
import { CreditError, reserve } from "@/lib/credits";
import { planAllowances, runsToday } from "@/lib/plans";
import { db } from "@/lib/db";
import { researchRuns } from "@/lib/db/schema";

import { featureAllowed, featureOffMessage } from "@/lib/access/features";
import { AiUnavailableError } from "@/lib/ai/client";
import { recordAudit } from "@/lib/audit";
import { auditActor, requireUser } from "@/lib/auth/guards";
import { FetchDetailsError, fetchDetails } from "@/lib/discovery/fetch-details";
import { RunError, cancelRun, createRun, dismissResult, saveResult } from "@/lib/discovery/opportunities";
import { enqueueRun } from "@/lib/jobs/dispatch";
import { fail, ok, zodFieldErrors, type ActionResult } from "@/lib/forms/result";
import { logger } from "@/lib/logger";
import {
  OpportunityError,
  bulkUpdate,
  createPrivateOpportunity,
  deletePrivateOpportunity,
  getOpportunity,
  moveApplication,
  saveOpportunity,
  unsaveOpportunity,
  updatePrivateOpportunity,
  updateTracking,
} from "@/lib/opportunities";
import { createReport } from "@/lib/opportunities/admin";
import { recheckOpportunity } from "@/lib/opportunities/link-check";
import { localToInstant } from "@/lib/opportunities/dates";
import { isHttpUrl } from "@/lib/opportunities/normalize";
import {
  bulkSchema,
  checklistSchema,
  dismissSchema,
  moveSchema,
  opportunityFormSchema,
  problemReportSchema,
  runRequestSchema,
  suggestEditSchema,
  trackingSchema,
  type OpportunityFormInput,
} from "@/lib/opportunities/schemas";
import { LIMITS, rateLimit, retryMessage } from "@/lib/rate-limit";
import { getRequestMeta } from "@/lib/request";
import { getProfile } from "@/lib/profile";

const CHECK = "Check the highlighted fields.";
const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);

function known(error: unknown): string | null {
  if (error instanceof OpportunityError || error instanceof RunError || error instanceof FetchDetailsError) return error.message;
  if (error instanceof AiUnavailableError) return error.userMessage;
  if (error instanceof CreditError) return error.message;
  return null;
}

async function guard<T>(fn: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await fn();
  } catch (error) {
    const msg = known(error);
    if (msg) return fail(msg);
    if ((error as { digest?: string }).digest?.startsWith("NEXT_")) throw error;
    logger.error({ err: error }, "opportunity action failed");
    return fail("Something went wrong. Try again.");
  }
}

// --- Discovery -------------------------------------------------------------------------------------

export async function startRunAction(input: unknown): Promise<ActionResult<{ runId: string }>> {
  const ctx = await requireUser({ next: "/dashboard/opportunities" });
  return guard(async () => {
    if (!featureAllowed(ctx.settings.featureFlags, "discovery", ctx.isAdmin)) return fail(featureOffMessage(ctx.settings.featureFlags, "discovery"));
    const parsed = runRequestSchema.safeParse(input);
    if (!parsed.success) return fail(CHECK, zodFieldErrors(parsed.error.issues));
    const limit = await rateLimit("discovery", ctx.user.id, LIMITS.discoveryRun);
    if (!limit.ok) return fail(retryMessage(limit));
    const profile = await getProfile(ctx.user.id);
    if (!profile.onboardedAt) return fail("Finish setting up your profile first: discovery uses your goals.");
    const { mode, hint, countries, types, topics } = parsed.data;
    const allow = await planAllowances(ctx.user.id);
    if (mode === "deep" && !allow.deepDiscovery) return fail(`Deep searches are not included in your ${allow.planName ?? "current"} plan. Use a quick search, or choose another plan.`);
    if (allow.maxRunsPerDay !== null && (await runsToday(ctx.user.id)) >= allow.maxRunsPerDay) return fail(`Your plan allows ${allow.maxRunsPerDay} searches a day. Try again tomorrow.`);
    const client = await resolveClient(ctx.user.id, "discovery");
    const runId = await createRun(ctx.user.id, { mode, hint, filters: { countries, types, topics } });
    try {
      await reserve(ctx.user.id, mode === "deep" ? "discovery_deep" : "discovery_quick", client.keySource, { ref: `run:${runId}` });
    } catch (error) {
      await db.delete(researchRuns).where(eq(researchRuns.id, runId));
      throw error;
    }
    await recordAudit({ actor: auditActor(ctx), action: "discovery.started", targetType: "research_run", targetId: runId, diff: { mode }, ...(await getRequestMeta()) });
    await enqueueRun(runId);
    return ok({ runId }, "Discovery started. You can leave this page; you'll get a notification when it's done.");
  });
}

export async function cancelRunAction(runId: string): Promise<ActionResult> {
  const ctx = await requireUser({ next: "/dashboard/opportunities" });
  if (!isUuid(runId)) return fail("Unknown run.");
  const done = await cancelRun(ctx.user.id, runId);
  return done ? ok(undefined, "Stopping at the next step…") : fail("This run is not running.");
}

export async function saveResultAction(runId: string, index: number): Promise<ActionResult<{ opportunityId: string }>> {
  const ctx = await requireUser({ next: "/dashboard/opportunities" });
  if (!isUuid(runId) || !Number.isInteger(index) || index < 0) return fail("Unknown result.");
  return guard(async () => {
    const r = await saveResult(ctx.user.id, runId, index);
    return ok({ opportunityId: r.opportunityId }, r.already ? "Already saved." : "Saved to your applications.");
  });
}

export async function dismissResultAction(runId: string, index: number, input: unknown): Promise<ActionResult> {
  const ctx = await requireUser({ next: "/dashboard/opportunities" });
  if (!isUuid(runId) || !Number.isInteger(index) || index < 0) return fail("Unknown result.");
  const parsed = dismissSchema.safeParse(input ?? {});
  if (!parsed.success) return fail("Pick a reason.");
  return guard(async () => {
    await dismissResult(ctx.user.id, runId, index, parsed.data.reason || null);
    return ok(undefined, "Dismissed. It won't be suggested again.");
  });
}

export async function bulkResultsAction(runId: string, indexes: number[], action: "save" | "dismiss"): Promise<ActionResult<{ count: number }>> {
  const ctx = await requireUser({ next: "/dashboard/opportunities" });
  if (!isUuid(runId) || !Array.isArray(indexes) || indexes.length > 100 || !indexes.every((i) => Number.isInteger(i) && i >= 0)) return fail("Unknown results.");
  if (action !== "save" && action !== "dismiss") return fail("Unknown action.");
  return guard(async () => {
    let count = 0;
    for (const i of indexes) {
      if (action === "save") await saveResult(ctx.user.id, runId, i);
      else await dismissResult(ctx.user.id, runId, i, null);
      count++;
    }
    return ok({ count }, action === "save" ? `Saved ${count}.` : `Dismissed ${count}.`);
  });
}

// --- Catalog items ------------------------------------------------------------------------------------

export async function saveOpportunityAction(opportunityId: string): Promise<ActionResult<{ savedId: string }>> {
  const ctx = await requireUser({ next: "/dashboard/opportunities" });
  if (!isUuid(opportunityId)) return fail("Unknown opportunity.");
  return guard(async () => {
    const r = await saveOpportunity(ctx.user.id, opportunityId);
    return ok({ savedId: r.savedId }, r.already ? "Already saved." : "Saved to your applications.");
  });
}

export async function unsaveAction(savedId: string): Promise<ActionResult> {
  const ctx = await requireUser({ next: "/dashboard/applications" });
  if (!isUuid(savedId)) return fail("Unknown item.");
  return guard(async () => {
    await unsaveOpportunity(ctx.user.id, savedId);
    return ok(undefined, "Removed from your applications. Its notes and checklist were deleted.");
  });
}

export async function createOpportunityAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  const ctx = await requireUser({ next: "/dashboard/opportunities/new" });
  const parsed = opportunityFormSchema.safeParse(input);
  if (!parsed.success) return fail(CHECK, zodFieldErrors(parsed.error.issues));
  return guard(async () => {
    const r = await createPrivateOpportunity(ctx.user.id, parsed.data);
    if (!r.existed) await saveOpportunity(ctx.user.id, r.id);
    return ok({ id: r.id }, r.existed ? "You already added this one." : "Added and saved to your applications.");
  });
}

export async function updateOpportunityAction(id: string, input: unknown): Promise<ActionResult<{ id: string }>> {
  const ctx = await requireUser({ next: "/dashboard/opportunities" });
  if (!isUuid(id)) return fail("Unknown opportunity.");
  const parsed = opportunityFormSchema.safeParse(input);
  if (!parsed.success) return fail(CHECK, zodFieldErrors(parsed.error.issues));
  return guard(async () => {
    await updatePrivateOpportunity(ctx.user.id, id, parsed.data);
    return ok({ id }, "Saved.");
  });
}

export async function deleteOpportunityAction(id: string): Promise<ActionResult> {
  const ctx = await requireUser({ next: "/dashboard/opportunities" });
  if (!isUuid(id)) return fail("Unknown opportunity.");
  const done = await deletePrivateOpportunity(ctx.user.id, id);
  return done ? ok(undefined, "Deleted.") : fail("You can only delete items you added yourself.");
}

export async function fetchDetailsAction(url: string): Promise<ActionResult<{ values: Partial<OpportunityFormInput>; found: string[] }>> {
  const ctx = await requireUser({ next: "/dashboard/opportunities/new" });
  if (typeof url !== "string" || !isHttpUrl(url)) return fail("Paste the full official link first.");
  return guard(async () => {
    if (!featureAllowed(ctx.settings.featureFlags, "discovery", ctx.isAdmin)) return fail(featureOffMessage(ctx.settings.featureFlags, "discovery"));
    const limit = await rateLimit("fetch-details", ctx.user.id, LIMITS.fetchDetails);
    if (!limit.ok) return fail(retryMessage(limit));
    const r = await fetchDetails(ctx.user.id, url);
    return ok(r, r.found.length ? "Details filled in from the page. Review each field before saving." : "Some details were filled in. Review them before saving.");
  });
}

export async function recheckAction(opportunityId: string): Promise<ActionResult> {
  const ctx = await requireUser({ next: "/dashboard/opportunities" });
  if (!isUuid(opportunityId)) return fail("Unknown opportunity.");
  return guard(async () => {
    if (!(await getOpportunity(ctx.user.id, opportunityId, { isAdmin: ctx.isAdmin }))) return fail("Unknown opportunity.");
    const user = await rateLimit("recheck-user", ctx.user.id, LIMITS.recheckUser);
    if (!user.ok) return fail(retryMessage(user));
    const item = await rateLimit("recheck", opportunityId, LIMITS.recheckItem);
    if (!item.ok) return fail(`This link was checked recently. Try again in ${Math.max(1, Math.ceil(item.retryAfterSeconds / 60))} minutes.`);
    const r = await recheckOpportunity(opportunityId);
    return ok(undefined, r.message);
  });
}

export async function reportProblemAction(opportunityId: string, input: unknown): Promise<ActionResult> {
  const ctx = await requireUser({ next: "/dashboard/opportunities" });
  if (!isUuid(opportunityId)) return fail("Unknown opportunity.");
  const parsed = problemReportSchema.safeParse(input);
  if (!parsed.success) return fail(CHECK, zodFieldErrors(parsed.error.issues));
  return guard(async () => {
    const limit = await rateLimit("report", ctx.user.id, LIMITS.report);
    if (!limit.ok) return fail(retryMessage(limit));
    await createReport(ctx.user.id, opportunityId, "problem", { reason: parsed.data.reason, note: parsed.data.note || null });
    return ok(undefined, "Thanks. An administrator will review it.");
  });
}

export async function suggestEditAction(opportunityId: string, input: unknown): Promise<ActionResult> {
  const ctx = await requireUser({ next: "/dashboard/opportunities" });
  if (!isUuid(opportunityId)) return fail("Unknown opportunity.");
  const parsed = suggestEditSchema.safeParse(input);
  if (!parsed.success) return fail(CHECK, zodFieldErrors(parsed.error.issues));
  return guard(async () => {
    const limit = await rateLimit("report", ctx.user.id, LIMITS.report);
    if (!limit.ok) return fail(retryMessage(limit));
    await createReport(ctx.user.id, opportunityId, "edit", { field: parsed.data.field, value: parsed.data.value, sourceUrl: parsed.data.sourceUrl });
    return ok(undefined, "Thanks. An administrator will check the source and apply it.");
  });
}

export async function suggestCatalogAction(opportunityId: string): Promise<ActionResult> {
  const ctx = await requireUser({ next: "/dashboard/opportunities" });
  if (!isUuid(opportunityId)) return fail("Unknown opportunity.");
  return guard(async () => {
    await createReport(ctx.user.id, opportunityId, "catalog", {});
    return ok(undefined, "Sent for review. If approved, it becomes visible to everyone.");
  });
}

// --- Tracking -------------------------------------------------------------------------------------------

export async function updateTrackingAction(savedId: string, input: unknown): Promise<ActionResult> {
  const ctx = await requireUser({ next: "/dashboard/applications" });
  if (!isUuid(savedId)) return fail("Unknown item.");
  const parsed = trackingSchema.safeParse(input);
  if (!parsed.success) return fail(CHECK, zodFieldErrors(parsed.error.issues));
  return guard(async () => {
    const d = parsed.data;
    await updateTracking(ctx.user.id, savedId, {
      priority: d.priority,
      personalDeadline: d.personalDeadline || null,
      notes: d.notes || null,
      applicationRef: d.applicationRef || null,
      submittedAt: d.submittedAt || null,
      decisionAt: d.decisionAt || null,
      outcome: d.outcome || null,
    });
    return ok(undefined, "Saved.");
  });
}

export async function checklistAction(savedId: string, input: unknown): Promise<ActionResult> {
  const ctx = await requireUser({ next: "/dashboard/applications" });
  if (!isUuid(savedId)) return fail("Unknown item.");
  const parsed = checklistSchema.safeParse(input);
  if (!parsed.success) return fail(CHECK, zodFieldErrors(parsed.error.issues));
  return guard(async () => {
    await updateTracking(ctx.user.id, savedId, { checklist: parsed.data.items });
    return ok(undefined, "Checklist saved.");
  });
}

export async function moveAction(savedId: string, input: unknown, index: number | null = null): Promise<ActionResult> {
  const ctx = await requireUser({ next: "/dashboard/applications" });
  if (!isUuid(savedId)) return fail("Unknown item.");
  const parsed = moveSchema.safeParse(input);
  if (!parsed.success) return fail(CHECK, zodFieldErrors(parsed.error.issues));
  return guard(async () => {
    const d = parsed.data;
    const tz = (await getProfile(ctx.user.id)).timezone;
    const interviewAt = d.status === "interview" && d.interviewDate ? localToInstant(d.interviewDate, d.interviewTime || "09:00", tz) : null;
    await moveApplication(ctx.user.id, savedId, d.status, {
      submittedAt: d.submittedAt || null,
      interviewAt,
      interviewMode: d.interviewMode || null,
      index: Number.isInteger(index) ? index : null,
    });
    return ok(undefined, "Moved.");
  });
}

export async function bulkAction(input: unknown): Promise<ActionResult<{ count: number }>> {
  const ctx = await requireUser({ next: "/dashboard/applications" });
  const parsed = bulkSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check your selection.");
  const d = parsed.data;
  return guard(async () => {
    const action =
      d.action === "status" && d.status
        ? ({ kind: "status", status: d.status } as const)
        : d.action === "priority" && d.priority
          ? ({ kind: "priority", priority: d.priority } as const)
          : d.action === "archive" || d.action === "unarchive" || d.action === "remove"
            ? ({ kind: d.action } as const)
            : null;
    if (!action) return fail("Choose what to change.");
    const count = await bulkUpdate(ctx.user.id, d.ids, action);
    return ok({ count }, `Updated ${count} item${count === 1 ? "" : "s"}.`);
  });
}
