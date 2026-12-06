import "server-only";
import { and, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { emailDrafts, outreach, outreachEvents, professorEmails, professorHistory, professorReports, professors, publicationsCache, users } from "@/lib/db/schema";
import { notify, notifyAdmins } from "@/lib/notifications";
import type { ReportKind } from "@/lib/opportunities/constants";
import { urlKey } from "@/lib/opportunities/normalize";
import { ProfessorError, updateProfessorFromForm, type Professor } from "./index";
import { professorDedupKey, sameUniversity } from "./normalize";
import type { ProfessorForm } from "./schemas";

/** Reports, suggested edits and catalog suggestions for professors (same queue as SPEC §F.9). */
export async function createProfReport(
  userId: string,
  professorId: string,
  kind: ReportKind,
  payload: { reason?: string | null; field?: string | null; value?: string | null; sourceUrl?: string | null; note?: string | null },
): Promise<void> {
  const [p] = await db
    .select({ id: professors.id, name: professors.fullName, visibility: professors.visibility, createdBy: professors.createdBy })
    .from(professors)
    .where(and(eq(professors.id, professorId), isNull(professors.mergedInto)))
    .limit(1);
  if (!p || (p.visibility === "private" && p.createdBy !== userId)) throw new ProfessorError("This professor is not available.");
  if (kind === "catalog" && (p.visibility !== "private" || p.createdBy !== userId)) throw new ProfessorError("Only professors you added can be suggested for the catalog.");
  if (kind === "edit" && p.visibility !== "catalog") throw new ProfessorError("Edit your own entries directly.");
  const [open] = await db
    .select({ id: professorReports.id })
    .from(professorReports)
    .where(and(eq(professorReports.professorId, professorId), eq(professorReports.userId, userId), eq(professorReports.kind, kind), eq(professorReports.status, "open")))
    .limit(1);
  if (open && kind !== "edit") throw new ProfessorError("You already sent this. An administrator will review it.");
  await db.insert(professorReports).values({
    professorId,
    userId,
    kind,
    reason: payload.reason ?? null,
    field: payload.field ?? null,
    value: payload.value ?? null,
    sourceUrl: payload.sourceUrl ?? null,
    note: payload.note ?? null,
  });
  if (kind === "problem") await db.update(professors).set({ flagged: true }).where(eq(professors.id, professorId));
  await notifyAdmins({
    kind: `catalog.${kind}`,
    title: kind === "problem" ? `Problem reported: ${p.name}` : kind === "edit" ? `Edit suggested: ${p.name}` : `Suggested for the catalog: ${p.name}`,
    link: "/dashboard/admin/catalog?entity=professors&tab=queue",
  });
}

export async function listProfReports(status: "open" | "resolved" | "dismissed" = "open", limit = 100) {
  return db
    .select({ report: professorReports, name: professors.fullName, university: professors.university, visibility: professors.visibility, userEmail: users.email })
    .from(professorReports)
    .innerJoin(professors, eq(professors.id, professorReports.professorId))
    .leftJoin(users, eq(users.id, professorReports.userId))
    .where(eq(professorReports.status, status))
    .orderBy(desc(professorReports.createdAt))
    .limit(limit);
}

export async function openProfReportCount(): Promise<number> {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(professorReports).where(eq(professorReports.status, "open"));
  return Number(r?.n ?? 0);
}

export async function resolveProfReport(reportId: string, adminId: string, outcome: "resolved" | "dismissed") {
  const [row] = await db
    .update(professorReports)
    .set({ status: outcome, resolvedBy: adminId, resolvedAt: new Date() })
    .where(and(eq(professorReports.id, reportId), eq(professorReports.status, "open")))
    .returning();
  if (!row) return null;
  const [stillOpen] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(professorReports)
    .where(and(eq(professorReports.professorId, row.professorId), eq(professorReports.kind, "problem"), eq(professorReports.status, "open")));
  if (!Number(stillOpen?.n)) await db.update(professors).set({ flagged: false }).where(eq(professors.id, row.professorId));
  if (row.userId) {
    await notify(row.userId, {
      kind: "catalog.review",
      title: outcome === "resolved" ? "Thanks: your report was handled" : "Your report was reviewed",
      body: outcome === "resolved" ? "An administrator acted on it." : "An administrator reviewed it and made no change.",
      link: `/dashboard/professors/${row.professorId}`,
    });
  }
  return row;
}

const EDITABLE: Record<string, "text" | "url"> = {
  university: "text",
  department: "text",
  lab: "text",
  labUrl: "url",
  city: "text",
  researchSummary: "text",
  applicationInstructions: "text",
  profileUrl: "url",
};
export const PROF_SUGGESTABLE_FIELDS = Object.keys(EDITABLE);

export async function applyProfSuggestedEdit(reportId: string, adminId: string): Promise<void> {
  const [r] = await db.select().from(professorReports).where(eq(professorReports.id, reportId)).limit(1);
  if (!r || r.kind !== "edit" || r.status !== "open" || !r.field || r.value === null) throw new ProfessorError("This suggestion can't be applied.");
  const kind = EDITABLE[r.field];
  if (!kind) throw new ProfessorError("That field can't be edited this way. Edit the record instead.");
  if (kind === "url" && !/^https?:\/\//i.test(r.value)) throw new ProfessorError("The suggested value is not a link.");
  const [p] = await db.select().from(professors).where(eq(professors.id, r.professorId)).limit(1);
  if (!p) throw new ProfessorError("Not found.");
  const patch: Record<string, unknown> = { [r.field]: r.value, updatedAt: new Date() };
  if (r.field === "profileUrl") Object.assign(patch, { urlKey: urlKey(r.value), linkStatus: "unchecked" });
  if (r.field === "university" && !sameUniversity(p.university, r.value)) {
    Object.assign(patch, {
      dedupKey: professorDedupKey(p.fullName, r.value),
      movedFrom: p.university,
      affiliationHistory: [...p.affiliationHistory, { university: p.university, country: p.country, until: String(new Date().getUTCFullYear()), source: r.sourceUrl, recordedAt: new Date().toISOString() }],
    });
  }
  if (r.sourceUrl) patch.sources = [...p.sources, { url: r.sourceUrl, quote: r.value.slice(0, 500), field: r.field, checkedAt: new Date().toISOString() }];
  await db.transaction(async (tx) => {
    await tx.update(professors).set(patch).where(eq(professors.id, p.id));
    if (r.field === "university") await tx.update(professorEmails).set({ state: "outdated" }).where(and(eq(professorEmails.professorId, p.id), isNull(professorEmails.addedBy)));
    await tx.insert(professorHistory).values({ professorId: p.id, field: r.field!, oldValue: (p[r.field as keyof Professor] ?? null) as never, newValue: r.value as never, source: r.sourceUrl, actorId: adminId });
  });
  await resolveProfReport(reportId, adminId, "resolved");
}

/** Publish a user's private professor; merges into the catalog record when one exists. */
export async function publishProfessor(professorId: string, adminId: string): Promise<{ id: string; merged: boolean }> {
  const [p] = await db.select().from(professors).where(and(eq(professors.id, professorId), isNull(professors.mergedInto))).limit(1);
  if (!p) throw new ProfessorError("Not found.");
  if (p.visibility === "catalog") return { id: p.id, merged: false };
  const [clash] = await db
    .select({ id: professors.id })
    .from(professors)
    .where(and(eq(professors.visibility, "catalog"), isNull(professors.mergedInto), eq(professors.dedupKey, p.dedupKey)))
    .limit(1);
  if (clash) {
    await mergeProfessors(clash.id, p.id, adminId);
    return { id: clash.id, merged: true };
  }
  await db.update(professors).set({ visibility: "catalog", updatedAt: new Date() }).where(eq(professors.id, p.id));
  // Emails users typed for themselves become part of the shared record only if verified.
  await db.update(professorEmails).set({ addedBy: null }).where(and(eq(professorEmails.professorId, p.id), eq(professorEmails.state, "verified")));
  await db.insert(professorHistory).values({ professorId: p.id, field: "visibility", oldValue: "private" as never, newValue: "catalog" as never, source: "published by an administrator", actorId: adminId });
  return { id: p.id, merged: false };
}

/**
 * Merge two professor records: outreach, drafts, emails, publications, reports and
 * history move to the kept record. If a user tracked both, the kept tracking wins and
 * the other's timeline is moved into it. The removed record stays, marked merged.
 */
export async function mergeProfessors(keepId: string, removeId: string, adminId: string): Promise<{ movedOutreach: number }> {
  if (keepId === removeId) throw new ProfessorError("Pick two different records.");
  return db.transaction(async (tx) => {
    const both = await tx
      .select()
      .from(professors)
      .where(and(inArray(professors.id, [keepId, removeId]), isNull(professors.mergedInto)));
    const keep = both.find((p) => p.id === keepId);
    const remove = both.find((p) => p.id === removeId);
    if (!keep || !remove) throw new ProfessorError("One of the records no longer exists.");
    if (keep.visibility !== "catalog") throw new ProfessorError("The record you keep must be in the catalog.");
    let moved = 0;
    for (const o of await tx.select().from(outreach).where(eq(outreach.professorId, removeId))) {
      const [existing] = await tx
        .select()
        .from(outreach)
        .where(and(eq(outreach.userId, o.userId), eq(outreach.professorId, keepId)))
        .limit(1);
      if (existing) {
        await tx.update(outreachEvents).set({ outreachId: existing.id }).where(eq(outreachEvents.outreachId, o.id));
        const notes = [existing.notes, o.notes].filter(Boolean).join("\n\n");
        await tx
          .update(outreach)
          .set({ notes: notes || null, lastContactedAt: [existing.lastContactedAt, o.lastContactedAt].filter(Boolean).sort((a, b) => b!.getTime() - a!.getTime())[0] ?? null })
          .where(eq(outreach.id, existing.id));
        await tx.delete(outreach).where(eq(outreach.id, o.id));
      } else {
        await tx.update(outreach).set({ professorId: keepId }).where(eq(outreach.id, o.id));
        moved++;
      }
    }
    await tx.update(emailDrafts).set({ professorId: keepId }).where(eq(emailDrafts.professorId, removeId));
    const keepEmails = new Set((await tx.select({ e: professorEmails.email }).from(professorEmails).where(eq(professorEmails.professorId, keepId))).map((r) => r.e.toLowerCase()));
    for (const e of await tx.select().from(professorEmails).where(eq(professorEmails.professorId, removeId))) {
      if (keepEmails.has(e.email.toLowerCase())) await tx.delete(professorEmails).where(eq(professorEmails.id, e.id));
      else await tx.update(professorEmails).set({ professorId: keepId }).where(eq(professorEmails.id, e.id));
    }
    await tx.execute(sql`update ${publicationsCache} set professor_id = ${keepId} where professor_id = ${removeId}
      and not exists (select 1 from ${publicationsCache} k where k.professor_id = ${keepId} and k.source = ${publicationsCache}.source and k.external_id = ${publicationsCache}.external_id)`);
    await tx.update(professorReports).set({ professorId: keepId }).where(eq(professorReports.professorId, removeId));
    await tx.update(professorHistory).set({ professorId: keepId }).where(eq(professorHistory.professorId, removeId));
    await tx
      .update(professors)
      .set({ sources: [...keep.sources, ...remove.sources].slice(-60), nameVariants: [...new Set([...keep.nameVariants, remove.fullName])].slice(0, 10), updatedAt: new Date() })
      .where(eq(professors.id, keepId));
    await tx.update(professors).set({ mergedInto: keepId, updatedAt: new Date() }).where(eq(professors.id, removeId));
    await tx.insert(professorHistory).values({ professorId: keepId, field: "merged", oldValue: removeId as never, newValue: remove.fullName as never, source: null, actorId: adminId });
    return { movedOutreach: moved };
  });
}

/** Duplicate candidates: similar names (pg_trgm ≥ 0.6) at the same university. */
export async function profMergeCandidates(limit = 50) {
  const rows = await db.execute(sql`
    select a.id as a_id, a.full_name as a_name, a.university as a_uni, b.id as b_id, b.full_name as b_name, b.university as b_uni,
           similarity(a.full_name, b.full_name) as score
    from ${professors} a
    join ${professors} b on a.id < b.id
      and a.merged_into is null and b.merged_into is null
      and a.visibility = 'catalog' and b.visibility = 'catalog'
      and a.full_name % b.full_name
    where similarity(a.full_name, b.full_name) >= 0.6
    order by score desc
    limit ${limit * 3}`);
  return (rows as unknown as { rows: Record<string, unknown>[] }).rows
    .filter((r) => sameUniversity(String(r.a_uni), String(r.b_uni)))
    .slice(0, limit)
    .map((r) => ({ aId: String(r.a_id), aName: String(r.a_name), bId: String(r.b_id), bName: String(r.b_name), university: String(r.a_uni), score: Number(r.score) }));
}

export type AdminProfView = "all" | "flagged" | "review" | "private";

export async function adminListProfessors(view: AdminProfView, q: string, { limit = 50, offset = 0 } = {}) {
  const where = [isNull(professors.mergedInto)];
  if (view === "private") where.push(eq(professors.visibility, "private"));
  else where.push(eq(professors.visibility, "catalog"));
  if (view === "flagged") where.push(eq(professors.flagged, true));
  if (view === "review") where.push(eq(professors.verificationStatus, "needs_review"));
  if (q.trim()) {
    const like = `%${q.trim().replace(/[%_\\]/g, "\\$&")}%`;
    where.push(or(ilike(professors.fullName, like), ilike(professors.university, like), ilike(professors.profileUrl, like))!);
  }
  const rows = await db
    .select({
      prof: professors,
      saves: sql<number>`(select count(*)::int from ${outreach} o where o.professor_id = ${professors.id})`,
      ownerEmail: users.email,
    })
    .from(professors)
    .leftJoin(users, eq(users.id, professors.createdBy))
    .where(and(...where))
    .orderBy(desc(professors.updatedAt))
    .limit(limit + 1)
    .offset(offset);
  return { rows: rows.slice(0, limit), hasMore: rows.length > limit };
}

export async function adminUpdateProfessor(id: string, form: ProfessorForm, adminId: string): Promise<void> {
  const [row] = await db.select().from(professors).where(and(eq(professors.id, id), isNull(professors.mergedInto))).limit(1);
  if (!row) throw new ProfessorError("Not found.");
  await updateProfessorFromForm(row, form, adminId, "edited by an administrator");
}

export async function adminDeleteProfessor(id: string): Promise<{ removedOutreach: number }> {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(outreach).where(eq(outreach.professorId, id));
  await db.delete(professors).where(eq(professors.id, id));
  return { removedOutreach: Number(r?.n ?? 0) };
}
