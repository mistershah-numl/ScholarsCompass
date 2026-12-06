import "server-only";
import { and, desc, eq, ilike, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  applicationEvents,
  opportunities,
  opportunityHistory,
  opportunityReports,
  personalDeadlines,
  savedOpportunities,
  users,
} from "@/lib/db/schema";
import { notify, notifyAdmins } from "@/lib/notifications";
import { OpportunityError, updateOpportunityFromForm, type Opportunity } from "./index";
import { dedupKey, urlKey } from "./normalize";
import type { ReportKind } from "./constants";
import type { OpportunityFormData } from "./schemas";

/** Users' problem reports, suggested edits and catalog suggestions (SPEC §F.9). */
export async function createReport(
  userId: string,
  opportunityId: string,
  kind: ReportKind,
  payload: { reason?: string | null; field?: string | null; value?: string | null; sourceUrl?: string | null; note?: string | null },
): Promise<void> {
  const [opp] = await db
    .select({ id: opportunities.id, title: opportunities.title, visibility: opportunities.visibility, createdBy: opportunities.createdBy })
    .from(opportunities)
    .where(and(eq(opportunities.id, opportunityId), isNull(opportunities.mergedInto)))
    .limit(1);
  if (!opp || (opp.visibility === "private" && opp.createdBy !== userId)) throw new OpportunityError("This opportunity is not available.");
  if (kind === "catalog" && (opp.visibility !== "private" || opp.createdBy !== userId)) throw new OpportunityError("Only your own private items can be suggested for the catalog.");
  if (kind === "edit" && opp.visibility !== "catalog") throw new OpportunityError("Edit your own items directly.");
  const [open] = await db
    .select({ id: opportunityReports.id })
    .from(opportunityReports)
    .where(and(eq(opportunityReports.opportunityId, opportunityId), eq(opportunityReports.userId, userId), eq(opportunityReports.kind, kind), eq(opportunityReports.status, "open")))
    .limit(1);
  if (open && kind !== "edit") throw new OpportunityError("You already sent this. An administrator will review it.");
  await db.insert(opportunityReports).values({
    opportunityId,
    userId,
    kind,
    reason: payload.reason ?? null,
    field: payload.field ?? null,
    value: payload.value ?? null,
    sourceUrl: payload.sourceUrl ?? null,
    note: payload.note ?? null,
  });
  if (kind === "problem") await db.update(opportunities).set({ flagged: true }).where(eq(opportunities.id, opportunityId));
  await notifyAdmins({
    kind: `catalog.${kind}`,
    title: kind === "problem" ? `Problem reported: ${opp.title}` : kind === "edit" ? `Edit suggested: ${opp.title}` : `Suggested for the catalog: ${opp.title}`,
    link: "/dashboard/admin/catalog?tab=queue",
  });
}

export async function listReports(status: "open" | "resolved" | "dismissed" = "open", limit = 100) {
  return db
    .select({
      report: opportunityReports,
      title: opportunities.title,
      visibility: opportunities.visibility,
      officialUrl: opportunities.officialUrl,
      userEmail: users.email,
    })
    .from(opportunityReports)
    .innerJoin(opportunities, eq(opportunities.id, opportunityReports.opportunityId))
    .leftJoin(users, eq(users.id, opportunityReports.userId))
    .where(eq(opportunityReports.status, status))
    .orderBy(desc(opportunityReports.createdAt))
    .limit(limit);
}

export async function openReportCount(): Promise<number> {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(opportunityReports).where(eq(opportunityReports.status, "open"));
  return Number(r?.n ?? 0);
}

export async function resolveReport(reportId: string, adminId: string, outcome: "resolved" | "dismissed"): Promise<typeof opportunityReports.$inferSelect | null> {
  const [row] = await db
    .update(opportunityReports)
    .set({ status: outcome, resolvedBy: adminId, resolvedAt: new Date() })
    .where(and(eq(opportunityReports.id, reportId), eq(opportunityReports.status, "open")))
    .returning();
  if (!row) return null;
  const [stillOpen] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(opportunityReports)
    .where(and(eq(opportunityReports.opportunityId, row.opportunityId), eq(opportunityReports.kind, "problem"), eq(opportunityReports.status, "open")));
  if (!Number(stillOpen?.n)) await db.update(opportunities).set({ flagged: false }).where(eq(opportunities.id, row.opportunityId));
  if (row.userId) {
    await notify(row.userId, {
      kind: "catalog.review",
      title: outcome === "resolved" ? "Thanks: your report was handled" : "Your report was reviewed",
      body: outcome === "resolved" ? "An administrator acted on it." : "An administrator reviewed it and made no change.",
      link: `/dashboard/opportunities/${row.opportunityId}`,
    });
  }
  return row;
}

/** Apply a suggested field edit (field must be a simple text/number column). */
const EDITABLE: Record<string, "text" | "number" | "url"> = {
  title: "text",
  institution: "text",
  department: "text",
  city: "text",
  description: "text",
  eligibilityNotes: "text",
  instructions: "text",
  officialUrl: "url",
  portalUrl: "url",
  contactEmail: "text",
  stipendAmount: "number",
  tuitionAmount: "number",
  applicationFee: "number",
  minGpa: "number",
};
export const SUGGESTABLE_FIELDS = Object.keys(EDITABLE);

export async function applySuggestedEdit(reportId: string, adminId: string): Promise<void> {
  const [r] = await db.select().from(opportunityReports).where(eq(opportunityReports.id, reportId)).limit(1);
  if (!r || r.kind !== "edit" || r.status !== "open" || !r.field || r.value === null) throw new OpportunityError("This suggestion can't be applied.");
  const kind = EDITABLE[r.field];
  if (!kind) throw new OpportunityError("That field can't be edited this way. Edit the record instead.");
  const value = kind === "number" ? Number(r.value) : r.value;
  if (kind === "number" && !Number.isFinite(value)) throw new OpportunityError("The suggested value is not a number.");
  if (kind === "url" && !/^https?:\/\//i.test(String(value))) throw new OpportunityError("The suggested value is not a link.");
  const [opp] = await db.select().from(opportunities).where(eq(opportunities.id, r.opportunityId)).limit(1);
  if (!opp) throw new OpportunityError("Not found.");
  const patch: Record<string, unknown> = { [r.field]: value, updatedAt: new Date() };
  if (r.field === "officialUrl") Object.assign(patch, { urlKey: urlKey(String(value)), linkStatus: "unchecked" });
  if (r.field === "title" || r.field === "institution") {
    Object.assign(patch, { dedupKey: dedupKey({ ...opp, [r.field]: value } as Opportunity) });
  }
  if (r.sourceUrl) {
    patch.sources = [...opp.sources, { url: r.sourceUrl, quote: String(value).slice(0, 500), field: r.field, checkedAt: new Date().toISOString() }];
  }
  await db.transaction(async (tx) => {
    await tx.update(opportunities).set(patch).where(eq(opportunities.id, opp.id));
    await tx.insert(opportunityHistory).values({
      opportunityId: opp.id,
      field: r.field!,
      oldValue: (opp[r.field as keyof Opportunity] ?? null) as never,
      newValue: value as never,
      source: r.sourceUrl,
      actorId: adminId,
    });
  });
  await resolveReport(reportId, adminId, "resolved");
}

/**
 * Publish a user's private item to the shared catalog. If the catalog already
 * has the same record, the private one is merged into it instead.
 */
export async function publishToCatalog(opportunityId: string, adminId: string): Promise<{ id: string; merged: boolean }> {
  const [opp] = await db.select().from(opportunities).where(and(eq(opportunities.id, opportunityId), isNull(opportunities.mergedInto))).limit(1);
  if (!opp) throw new OpportunityError("Not found.");
  if (opp.visibility === "catalog") return { id: opp.id, merged: false };
  const [clash] = await db
    .select({ id: opportunities.id })
    .from(opportunities)
    .where(and(eq(opportunities.visibility, "catalog"), isNull(opportunities.mergedInto), or(eq(opportunities.dedupKey, opp.dedupKey), eq(opportunities.urlKey, opp.urlKey))))
    .limit(1);
  if (clash) {
    await mergeOpportunities(clash.id, opp.id, adminId);
    return { id: clash.id, merged: true };
  }
  await db
    .update(opportunities)
    .set({ visibility: "catalog", createdVia: opp.createdVia, updatedAt: new Date() })
    .where(eq(opportunities.id, opp.id));
  await db.insert(opportunityHistory).values({ opportunityId: opp.id, field: "visibility", oldValue: "private" as never, newValue: "catalog" as never, source: "published by an administrator", actorId: adminId });
  return { id: opp.id, merged: false };
}

/**
 * Merge (SPEC §F.5): keep one record and move every reference to it (saves,
 * reports, history, personal deadlines). If a user saved both, their tracking on
 * the kept record wins and the other is folded into its notes. The removed record
 * stays (marked merged) so the merge is traceable.
 */
export async function mergeOpportunities(keepId: string, removeId: string, adminId: string): Promise<{ movedSaves: number }> {
  if (keepId === removeId) throw new OpportunityError("Pick two different records.");
  return db.transaction(async (tx) => {
    const both = await tx
      .select()
      .from(opportunities)
      .where(and(inArray(opportunities.id, [keepId, removeId]), isNull(opportunities.mergedInto)));
    const keep = both.find((o) => o.id === keepId);
    const remove = both.find((o) => o.id === removeId);
    if (!keep || !remove) throw new OpportunityError("One of the records no longer exists.");
    if (keep.visibility !== "catalog") throw new OpportunityError("The record you keep must be in the catalog.");
    const saves = await tx.select().from(savedOpportunities).where(eq(savedOpportunities.opportunityId, removeId));
    let moved = 0;
    for (const s of saves) {
      const [existing] = await tx
        .select()
        .from(savedOpportunities)
        .where(and(eq(savedOpportunities.userId, s.userId), eq(savedOpportunities.opportunityId, keepId)))
        .limit(1);
      if (existing) {
        const notes = [existing.notes, s.notes].filter(Boolean).join("\n\n");
        await tx.update(savedOpportunities).set({ notes: notes || null }).where(eq(savedOpportunities.id, existing.id));
        await tx.insert(applicationEvents).values({ savedId: existing.id, kind: "merged", fromValue: remove.title, toValue: keep.title });
        await tx.delete(savedOpportunities).where(eq(savedOpportunities.id, s.id));
      } else {
        await tx.update(savedOpportunities).set({ opportunityId: keepId }).where(eq(savedOpportunities.id, s.id));
        await tx.insert(applicationEvents).values({ savedId: s.id, kind: "merged", fromValue: remove.title, toValue: keep.title });
        moved++;
      }
    }
    await tx.update(opportunityReports).set({ opportunityId: keepId }).where(eq(opportunityReports.opportunityId, removeId));
    await tx.update(personalDeadlines).set({ opportunityId: keepId }).where(eq(personalDeadlines.opportunityId, removeId));
    await tx.update(opportunityHistory).set({ opportunityId: keepId }).where(eq(opportunityHistory.opportunityId, removeId));
    const sources = [...keep.sources, ...remove.sources].slice(-60);
    await tx.update(opportunities).set({ sources, updatedAt: new Date() }).where(eq(opportunities.id, keepId));
    await tx.update(opportunities).set({ mergedInto: keepId, updatedAt: new Date() }).where(eq(opportunities.id, removeId));
    await tx.insert(opportunityHistory).values({ opportunityId: keepId, field: "merged", oldValue: removeId as never, newValue: remove.title as never, source: null, actorId: adminId });
    return { movedSaves: moved };
  });
}

/** Merge candidates (SPEC §F.5): title similarity ≥ 0.6 at the same institution. */
export async function mergeCandidates(limit = 50) {
  const rows = await db.execute(sql`
    select a.id as a_id, a.title as a_title, b.id as b_id, b.title as b_title, coalesce(a.institution, a.provider) as institution,
           similarity(a.title, b.title) as score
    from ${opportunities} a
    join ${opportunities} b on a.id < b.id
      and a.merged_into is null and b.merged_into is null
      and a.visibility = 'catalog' and b.visibility = 'catalog'
      and coalesce(a.university_id::text, lower(coalesce(a.institution, a.provider, ''))) = coalesce(b.university_id::text, lower(coalesce(b.institution, b.provider, '')))
      and a.title % b.title
    where similarity(a.title, b.title) >= 0.6
    order by score desc
    limit ${limit}`);
  return (rows as unknown as { rows: Record<string, unknown>[] }).rows.map((r) => ({
    aId: String(r.a_id),
    aTitle: String(r.a_title),
    bId: String(r.b_id),
    bTitle: String(r.b_title),
    institution: r.institution ? String(r.institution) : null,
    score: Number(r.score),
  }));
}

export type AdminCatalogView = "all" | "programs" | "scholarships" | "private" | "flagged" | "review";

export async function adminListOpportunities(view: AdminCatalogView, q: string, { limit = 50, offset = 0 } = {}) {
  const where = [isNull(opportunities.mergedInto)];
  if (view === "programs") where.push(eq(opportunities.type, "program"));
  if (view === "scholarships") where.push(inArray(opportunities.type, ["scholarship", "fellowship"]));
  if (view === "private") where.push(eq(opportunities.visibility, "private"));
  else where.push(ne(opportunities.visibility, "private"));
  if (view === "flagged") where.push(eq(opportunities.flagged, true));
  if (view === "review") where.push(inArray(opportunities.verificationStatus, ["needs_review", "stale"]));
  if (q.trim()) {
    const like = `%${q.trim().replace(/[%_\\]/g, "\\$&")}%`;
    where.push(or(ilike(opportunities.title, like), ilike(opportunities.institution, like), ilike(opportunities.officialUrl, like))!);
  }
  const rows = await db
    .select({
      opp: opportunities,
      saves: sql<number>`(select count(*)::int from ${savedOpportunities} s where s.opportunity_id = ${opportunities.id})`,
      ownerEmail: users.email,
    })
    .from(opportunities)
    .leftJoin(users, eq(users.id, opportunities.createdBy))
    .where(and(...where))
    .orderBy(desc(opportunities.updatedAt))
    .limit(limit + 1)
    .offset(offset);
  return { rows: rows.slice(0, limit), hasMore: rows.length > limit };
}

export async function adminUpdateOpportunity(id: string, form: OpportunityFormData, adminId: string): Promise<void> {
  const [row] = await db.select().from(opportunities).where(and(eq(opportunities.id, id), isNull(opportunities.mergedInto))).limit(1);
  if (!row) throw new OpportunityError("Not found.");
  await updateOpportunityFromForm(row, form, adminId, "edited by an administrator");
}

export async function adminDeleteOpportunity(id: string): Promise<{ removedSaves: number }> {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(savedOpportunities).where(eq(savedOpportunities.opportunityId, id));
  await db.delete(opportunities).where(eq(opportunities.id, id));
  return { removedSaves: Number(r?.n ?? 0) };
}
