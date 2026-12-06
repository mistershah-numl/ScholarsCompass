import "server-only";
import { and, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { outreach, professorEmails, professorHistory, professors, publicationsCache } from "@/lib/db/schema";
import { logger } from "@/lib/logger";
import { textContains } from "@/lib/net/html";
import { createPageReader, type ReadPage } from "@/lib/net/page-reader";
import { notify } from "@/lib/notifications";
import { createScholarLookup, type ScholarLookup } from "@/lib/scholar";
import { sameUniversity } from "./normalize";
import { activityFrom } from "./verify";

export type RecheckResult = { changes: string[]; linkStatus: string };

/**
 * Re-check one professor (BP §6A.2 re-verification): the profile page still
 * works and names them, their verified emails are still on it, and scholarly
 * records do not show a move. Changes are recorded and savers are told.
 */
export async function recheckProfessor(id: string, deps: { readPage?: ReadPage; scholar?: ScholarLookup } = {}): Promise<RecheckResult> {
  const [prof] = await db.select().from(professors).where(and(eq(professors.id, id), isNull(professors.mergedInto))).limit(1);
  if (!prof) throw new Error("not found");
  const readPage = deps.readPage ?? createPageReader();
  const scholar = deps.scholar ?? createScholarLookup();
  const now = new Date();
  const changes: string[] = [];
  const history: (typeof professorHistory.$inferInsert)[] = [];
  const page = await readPage(prof.profileUrl);
  let linkStatus: typeof prof.linkStatus = "valid";
  if (!page.ok) {
    linkStatus = page.reason === "robots" || page.reason === "blocked" ? "blocked" : "broken";
    if (linkStatus === "broken") changes.push(page.reason === "soft404" ? "Profile page now says it was not found." : `Profile page is broken: ${page.message}`);
  } else {
    const last = prof.fullName.split(/\s+/).slice(-1)[0] ?? prof.fullName;
    if (!textContains(page.text, last)) {
      linkStatus = "changed";
      changes.push("The profile page no longer mentions them.");
    } else if (page.redirected) linkStatus = "redirected";
    // Verified emails must still be on the page (exactly).
    const emails = await db.select().from(professorEmails).where(and(eq(professorEmails.professorId, id), eq(professorEmails.state, "verified"), isNull(professorEmails.addedBy)));
    const gone = emails.filter((e) => e.sourceUrl && e.sourceUrl === prof.profileUrl && !(page.emails?.includes(e.email) || page.text.includes(e.email)));
    if (gone.length && linkStatus !== "changed") {
      await db.update(professorEmails).set({ state: "unverified", checkedAt: now }).where(inArray(professorEmails.id, gone.map((e) => e.id)));
      changes.push(`Email changed: ${gone.map((e) => e.email).join(", ")} is no longer on their page.`);
      history.push({ professorId: id, field: "email", oldValue: gone.map((e) => e.email) as never, newValue: null, source: prof.profileUrl, actorId: null });
    }
  }

  // Scholarly records: activity, and a possible move.
  let activityLevel = prof.activityLevel;
  let recentPaperCount = prof.recentPaperCount;
  try {
    const record = await scholar({ name: prof.fullName, university: prof.university, orcid: prof.orcid });
    if (record) {
      recentPaperCount = record.recentCount;
      activityLevel = activityFrom(record.recentCount, prof.emeritus);
      const elsewhere = record.affiliations.filter((a) => a.current && !a.ended && !sameUniversity(a.university, prof.university));
      const endedHere = record.affiliations.some((a) => a.ended && sameUniversity(a.university, prof.university));
      if (endedHere && elsewhere[0]) changes.push(`May have moved to ${elsewhere[0].university} (scholarly records). Needs confirmation on an official page.`);
      for (const w of record.works.slice(0, 25)) {
        await db
          .insert(publicationsCache)
          .values({ professorId: id, source: w.source, externalId: w.externalId.slice(0, 200), title: w.title.slice(0, 500), year: w.year, venue: w.venue, url: w.url, coauthors: w.coauthors })
          .onConflictDoNothing();
      }
    }
  } catch (error) {
    logger.warn({ err: error, id }, "scholar refresh failed");
  }
  if (activityLevel !== prof.activityLevel) history.push({ professorId: id, field: "activityLevel", oldValue: prof.activityLevel as never, newValue: activityLevel as never, source: "scholarly records", actorId: null });

  const needsReview = linkStatus === "broken" || linkStatus === "changed" || changes.some((c) => c.startsWith("May have moved"));
  await db
    .update(professors)
    .set({
      linkStatus,
      finalUrl: page.ok ? page.finalUrl : prof.finalUrl,
      linkCheckedAt: now,
      lastCheckedAt: now,
      activityLevel,
      recentPaperCount,
      verificationStatus: needsReview ? "needs_review" : prof.verificationStatus === "needs_review" ? "verified" : prof.verificationStatus,
      updatedAt: now,
    })
    .where(eq(professors.id, id));
  if (linkStatus !== prof.linkStatus) history.push({ professorId: id, field: "linkStatus", oldValue: prof.linkStatus as never, newValue: linkStatus as never, source: prof.profileUrl, actorId: null });
  if (history.length) await db.insert(professorHistory).values(history);

  if (changes.length) {
    const savers = await db.select({ userId: outreach.userId }).from(outreach).where(eq(outreach.professorId, id));
    await Promise.all(
      savers.map((s) => notify(s.userId, { kind: "professor.changed", title: `Check ${prof.fullName}`, body: changes.join(" "), link: `/dashboard/professors/${id}` })),
    );
  }
  return { changes, linkStatus };
}

/** Weekly job: saved professors not checked for 6 days, oldest first, in batches. */
export async function reverifySavedProfessors(options: { limit: number; readPage?: ReadPage; scholar?: ScholarLookup }): Promise<{ checked: number; more: boolean }> {
  const cutoff = new Date(Date.now() - 6 * 24 * 60 * 60 * 1000);
  const rows = await db
    .selectDistinct({ id: professors.id, checkedAt: professors.lastCheckedAt })
    .from(professors)
    .innerJoin(outreach, eq(outreach.professorId, professors.id))
    .where(and(isNull(professors.mergedInto), or(isNull(professors.lastCheckedAt), lt(professors.lastCheckedAt, cutoff))))
    .orderBy(sql`${professors.lastCheckedAt} asc nulls first`)
    .limit(options.limit + 1);
  const batch = rows.slice(0, options.limit);
  const readPage = options.readPage ?? createPageReader();
  const scholar = options.scholar ?? createScholarLookup();
  for (const r of batch) {
    try {
      await recheckProfessor(r.id, { readPage, scholar });
    } catch (error) {
      logger.warn({ err: error, id: r.id }, "weekly professor re-check failed");
      await db.update(professors).set({ lastCheckedAt: new Date() }).where(eq(professors.id, r.id));
    }
  }
  return { checked: batch.length, more: rows.length > options.limit };
}
