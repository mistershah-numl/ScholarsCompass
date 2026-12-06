"use server";

import { recordAudit } from "@/lib/audit";
import { auditActor, requireUser } from "@/lib/auth/guards";
import { addPersonalDeadline, deletePersonalDeadline, disableCalendarFeed, markDeadline, regenerateCalendarToken } from "@/lib/deadlines";
import { fail, ok, zodFieldErrors, type ActionResult } from "@/lib/forms/result";
import { localToInstant } from "@/lib/opportunities/dates";
import { personalDeadlineSchema } from "@/lib/opportunities/schemas";
import { getProfile } from "@/lib/profile";
import { getPublicOrigin, getRequestMeta } from "@/lib/request";

const KEY = /^(opportunity|personal|interview):[0-9a-f-]{36}$/;

export async function markDoneAction(key: string, done: boolean): Promise<ActionResult> {
  const ctx = await requireUser({ next: "/dashboard/deadlines" });
  if (!KEY.test(key)) return fail("Unknown deadline.");
  try {
    await markDeadline(ctx.user.id, key, { done: Boolean(done) });
  } catch {
    return fail("Unknown deadline.");
  }
  return ok(undefined, done ? "Marked as done." : "Marked as not done.");
}

export async function snoozeAction(key: string, days: number): Promise<ActionResult> {
  const ctx = await requireUser({ next: "/dashboard/deadlines" });
  if (!KEY.test(key) || ![0, 1, 3, 7].includes(days)) return fail("Unknown deadline.");
  try {
    await markDeadline(ctx.user.id, key, { snoozeDays: days || null });
  } catch {
    return fail("Unknown deadline.");
  }
  return ok(undefined, days ? `Snoozed for ${days === 7 ? "a week" : `${days} day${days === 1 ? "" : "s"}`}.` : "Snooze removed.");
}

export async function addDeadlineAction(input: unknown): Promise<ActionResult> {
  const ctx = await requireUser({ next: "/dashboard/deadlines" });
  const parsed = personalDeadlineSchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  const tz = (await getProfile(ctx.user.id)).timezone;
  const dueAt = localToInstant(parsed.data.date, parsed.data.time || null, tz);
  if (!dueAt) return fail("Check the date.", { date: "Pick a valid date" });
  await addPersonalDeadline(ctx.user.id, { title: parsed.data.title, dueAt, url: parsed.data.url || null });
  return ok(undefined, "Deadline added.");
}

export async function deleteDeadlineAction(id: string): Promise<ActionResult> {
  const ctx = await requireUser({ next: "/dashboard/deadlines" });
  if (!/^[0-9a-f-]{36}$/i.test(id)) return fail("Unknown deadline.");
  return (await deletePersonalDeadline(ctx.user.id, id)) ? ok(undefined, "Deleted.") : fail("Unknown deadline.");
}

export async function regenerateFeedAction(): Promise<ActionResult<{ url: string }>> {
  const ctx = await requireUser({ next: "/dashboard/deadlines" });
  const token = await regenerateCalendarToken(ctx.user.id);
  await recordAudit({ actor: auditActor(ctx), action: "calendar.feed_regenerated", targetType: "user", targetId: ctx.user.id, ...(await getRequestMeta()) });
  return ok({ url: `${await getPublicOrigin()}/api/calendar/${token}.ics` }, "New private link created. The old link no longer works.");
}

export async function disableFeedAction(): Promise<ActionResult> {
  const ctx = await requireUser({ next: "/dashboard/deadlines" });
  await disableCalendarFeed(ctx.user.id);
  return ok(undefined, "Calendar link turned off.");
}
