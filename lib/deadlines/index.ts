import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gte, inArray, isNotNull, isNull, notInArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { calendarFeeds, deadlineMarks, opportunities, opportunityDeadlines, outreach, personalDeadlines, plans, professors, savedOpportunities, userPlans } from "@/lib/db/schema";
import { CLOSED_STATUSES, type DeadlineKind } from "@/lib/opportunities/constants";

/**
 * The deadlines page (SPEC §N.1): deadlines of saved, not-closed opportunities,
 * personal deadlines, interviews and professor follow-ups, with per-user done/snooze marks.
 */

export type DeadlineItemKind = DeadlineKind | "follow_up" | "plan";

export type DeadlineItem = {
  key: string;
  kind: DeadlineItemKind;
  title: string;
  subtitle: string | null;
  dueAt: Date;
  href: string | null;
  url: string | null;
  doneAt: Date | null;
  snoozedUntil: Date | null;
  personalId: string | null;
};

export async function listDeadlines(userId: string, options: { includeDone?: boolean; since?: Date } = {}): Promise<DeadlineItem[]> {
  const since = options.since ?? new Date(Date.now() - 60 * 24 * 60 * 60 * 1000);
  const [oppRows, personal, marks, followUps, planEnds] = await Promise.all([
    db
      .select({
        id: opportunityDeadlines.id,
        label: opportunityDeadlines.label,
        dueAt: opportunityDeadlines.dueAt,
        oppId: opportunities.id,
        title: opportunities.title,
        institution: opportunities.institution,
        provider: opportunities.provider,
        portalUrl: opportunities.portalUrl,
        officialUrl: opportunities.officialUrl,
      })
      .from(savedOpportunities)
      .innerJoin(opportunities, eq(opportunities.id, savedOpportunities.opportunityId))
      .innerJoin(opportunityDeadlines, eq(opportunityDeadlines.opportunityId, opportunities.id))
      .where(
        and(
          eq(savedOpportunities.userId, userId),
          isNull(savedOpportunities.archivedAt),
          notInArray(savedOpportunities.status, [...CLOSED_STATUSES]),
          gte(opportunityDeadlines.dueAt, since),
        ),
      ),
    db
      .select()
      .from(personalDeadlines)
      .where(and(eq(personalDeadlines.userId, userId), gte(personalDeadlines.dueAt, since))),
    db.select().from(deadlineMarks).where(eq(deadlineMarks.userId, userId)),
    db
      .select({ id: outreach.id, followUpAt: outreach.followUpAt, professorId: professors.id, name: professors.fullName, university: professors.university })
      .from(outreach)
      .innerJoin(professors, eq(professors.id, outreach.professorId))
      .where(and(eq(outreach.userId, userId), eq(outreach.status, "contacted"), isNotNull(outreach.followUpAt), gte(outreach.followUpAt, since))),
    // SPEC §N.1: plan expiry is a deadline too.
    db
      .select({ id: userPlans.id, endsAt: userPlans.endsAt, name: plans.name })
      .from(userPlans)
      .innerJoin(plans, eq(plans.id, userPlans.planId))
      .where(and(eq(userPlans.userId, userId), isNull(userPlans.endedAt), isNotNull(userPlans.endsAt), gte(userPlans.endsAt, since))),
  ]);
  const markOf = new Map(marks.map((m) => [m.deadlineKey, m]));
  const items: DeadlineItem[] = [
    ...oppRows.map((r) => ({
      key: `opportunity:${r.id}`,
      kind: "opportunity" as const,
      title: r.title,
      subtitle: [r.label, r.institution ?? r.provider].filter(Boolean).join(" · ") || null,
      dueAt: r.dueAt,
      href: `/dashboard/opportunities/${r.oppId}`,
      url: r.portalUrl ?? r.officialUrl,
      personalId: null,
    })),
    ...personal.map((p) => ({
      key: `${p.kind}:${p.id}`,
      kind: p.kind,
      title: p.title,
      subtitle: null,
      dueAt: p.dueAt,
      href: p.opportunityId ? `/dashboard/opportunities/${p.opportunityId}` : null,
      url: p.url,
      personalId: p.id,
    })),
    ...followUps.map((f) => ({
      key: `follow_up:${f.id}`,
      kind: "follow_up" as const,
      title: `Follow up with ${f.name}`,
      subtitle: f.university,
      dueAt: f.followUpAt!,
      href: `/dashboard/professors/${f.professorId}?view=outreach`,
      url: null,
      personalId: null,
    })),
    ...planEnds.map((p) => ({
      key: `plan:${p.id}`,
      kind: "plan" as const,
      title: `${p.name} plan ends`,
      subtitle: "Renew or choose another plan to keep your credits flowing",
      dueAt: p.endsAt!,
      href: "/dashboard/plans",
      url: null,
      personalId: null,
    })),
  ].map((i) => {
    const m = markOf.get(i.key);
    return { ...i, doneAt: m?.doneAt ?? null, snoozedUntil: m?.snoozedUntil ?? null };
  });
  return items.filter((i) => options.includeDone || !i.doneAt).sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime());
}

export type DeadlineGroup = "overdue" | "week" | "month" | "later";

export function groupOf(item: Pick<DeadlineItem, "dueAt" | "snoozedUntil">, now: Date): DeadlineGroup {
  const t = item.dueAt.getTime() - now.getTime();
  if (t < 0) return "overdue";
  if (t <= 7 * 864e5) return "week";
  if (t <= 31 * 864e5) return "month";
  return "later";
}

const KEY_RE = /^(opportunity|personal|interview|follow_up|plan):[0-9a-f-]{36}$/;

async function assertOwnsKey(userId: string, key: string): Promise<void> {
  if (!KEY_RE.test(key)) throw new Error("bad key");
  const [kind, id] = key.split(":");
  if (kind === "opportunity") {
    const [row] = await db
      .select({ id: opportunityDeadlines.id })
      .from(opportunityDeadlines)
      .innerJoin(savedOpportunities, and(eq(savedOpportunities.opportunityId, opportunityDeadlines.opportunityId), eq(savedOpportunities.userId, userId)))
      .where(eq(opportunityDeadlines.id, id))
      .limit(1);
    if (!row) throw new Error("not yours");
  } else if (kind === "plan") {
    const [row] = await db
      .select({ id: userPlans.id })
      .from(userPlans)
      .where(and(eq(userPlans.id, id), eq(userPlans.userId, userId)))
      .limit(1);
    if (!row) throw new Error("not yours");
  } else if (kind === "follow_up") {
    const [row] = await db
      .select({ id: outreach.id })
      .from(outreach)
      .where(and(eq(outreach.id, id), eq(outreach.userId, userId)))
      .limit(1);
    if (!row) throw new Error("not yours");
  } else {
    const [row] = await db
      .select({ id: personalDeadlines.id })
      .from(personalDeadlines)
      .where(and(eq(personalDeadlines.id, id), eq(personalDeadlines.userId, userId)))
      .limit(1);
    if (!row) throw new Error("not yours");
  }
}

export async function markDeadline(userId: string, key: string, patch: { done?: boolean; snoozeDays?: number | null }): Promise<void> {
  await assertOwnsKey(userId, key);
  const set: Partial<typeof deadlineMarks.$inferInsert> = {};
  if (patch.done !== undefined) set.doneAt = patch.done ? new Date() : null;
  if (patch.snoozeDays !== undefined) set.snoozedUntil = patch.snoozeDays ? new Date(Date.now() + patch.snoozeDays * 864e5) : null;
  await db
    .insert(deadlineMarks)
    .values({ userId, deadlineKey: key, ...set })
    .onConflictDoUpdate({ target: [deadlineMarks.userId, deadlineMarks.deadlineKey], set });
}

export async function addPersonalDeadline(userId: string, input: { title: string; dueAt: Date; url: string | null; opportunityId?: string | null }): Promise<string> {
  const [row] = await db
    .insert(personalDeadlines)
    .values({ userId, kind: "personal", title: input.title, dueAt: input.dueAt, url: input.url, opportunityId: input.opportunityId ?? null })
    .returning({ id: personalDeadlines.id });
  return row.id;
}

export async function deletePersonalDeadline(userId: string, id: string): Promise<boolean> {
  const rows = await db
    .delete(personalDeadlines)
    .where(and(eq(personalDeadlines.id, id), eq(personalDeadlines.userId, userId)))
    .returning({ id: personalDeadlines.id });
  if (rows.length) await db.delete(deadlineMarks).where(and(eq(deadlineMarks.userId, userId), inArray(deadlineMarks.deadlineKey, [`personal:${id}`, `interview:${id}`])));
  return rows.length > 0;
}

// --- Private calendar feed -------------------------------------------------------------------------

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/** Creates (or replaces) the feed token; the old URL stops working. Returns the new plaintext token once. */
export async function regenerateCalendarToken(userId: string): Promise<string> {
  const token = randomBytes(24).toString("base64url");
  await db
    .insert(calendarFeeds)
    .values({ userId, tokenHash: hash(token) })
    .onConflictDoUpdate({ target: calendarFeeds.userId, set: { tokenHash: hash(token), createdAt: new Date() } });
  return token;
}

export async function hasCalendarFeed(userId: string): Promise<boolean> {
  const [row] = await db.select({ u: calendarFeeds.userId }).from(calendarFeeds).where(eq(calendarFeeds.userId, userId)).limit(1);
  return Boolean(row);
}

export async function disableCalendarFeed(userId: string): Promise<void> {
  await db.delete(calendarFeeds).where(eq(calendarFeeds.userId, userId));
}

export async function userForCalendarToken(token: string): Promise<string | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const [row] = await db.select({ userId: calendarFeeds.userId }).from(calendarFeeds).where(eq(calendarFeeds.tokenHash, hash(token))).limit(1);
  return row?.userId ?? null;
}
