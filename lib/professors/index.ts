import "server-only";
import { and, asc, desc, eq, ilike, inArray, isNotNull, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  embeddings,
  emailDrafts,
  outreach,
  outreachEvents,
  professorEmails,
  professorHistory,
  professors,
  publicationsCache,
  type AffiliationRecord,
  type EvidenceSource,
} from "@/lib/db/schema";
import type { ProfileLite } from "@/lib/opportunities/fit";
import { urlKey } from "@/lib/opportunities/normalize";
import { textContains } from "@/lib/net/html";
import { createPageReader, type ReadPage } from "@/lib/net/page-reader";
import { dismissKey, dismissedKeys } from "@/lib/opportunities";
import { getProfile } from "@/lib/profile";
import type { CreatedVia } from "@/lib/opportunities/constants";
import type { Work } from "@/lib/scholar";
import {
  CONTACTED_STATUSES,
  FOLLOW_UP_DAYS_DEFAULT,
  NO_RESPONSE_AFTER_DAYS,
  NO_RESPONSE_AFTER_EMAILS,
  TAB_STATUSES,
  tabOf,
  type EmailState,
  type OutreachStatus,
  type OutreachTab,
  type PriorityGrade,
} from "./constants";
import { namesMatch, professorDedupKey, sameUniversity } from "./normalize";
import type { MarkSentInput, OutreachUpdateInput, ProfessorForm, ReplyInput } from "./schemas";
import { professorFit } from "./verify";

export type Professor = typeof professors.$inferSelect;
type NewProfessor = typeof professors.$inferInsert;
export type Outreach = typeof outreach.$inferSelect;
export type ProfessorEmail = typeof professorEmails.$inferSelect;
export type ProfessorData = Omit<NewProfessor, "id" | "dedupKey" | "urlKey" | "createdAt" | "updatedAt" | "createdVia" | "createdBy" | "visibility" | "mergedInto">;
export type EmailIn = { email: string; state: EmailState; sourceUrl: string | null };

export class ProfessorError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProfessorError";
  }
}

const DAY = 24 * 60 * 60 * 1000;
const ts = (d: Date) => sql`${d.toISOString()}::timestamptz`;

/** Catalog records (not merged away) plus the user's own private ones. */
export function visibleProf(userId: string): SQL {
  return and(isNull(professors.mergedInto), or(eq(professors.visibility, "catalog"), and(eq(professors.visibility, "private"), eq(professors.createdBy, userId))))!;
}

/** SPEC §G.4: contacted becomes follow_up_due once the follow-up date passes (a reminder state, so automatic). */
export function effectiveStatus(status: OutreachStatus, followUpAt: Date | null, now = new Date()): OutreachStatus {
  return status === "contacted" && followUpAt && followUpAt.getTime() <= now.getTime() ? "follow_up_due" : status;
}

function effectiveStatusSql(now: Date) {
  return sql<OutreachStatus>`(case when ${outreach.status} = 'contacted' and ${outreach.followUpAt} <= ${ts(now)} then 'follow_up_due' else ${outreach.status} end)`;
}

export const dismissKeyFor = (dedup: string) => `prof:${dedup}`;

// --- Reading ----------------------------------------------------------------------------------------------

export type ProfessorFilters = {
  q?: string;
  country?: string;
  university?: string;
  topic?: string;
  recruiting?: boolean;
  activity?: string;
  emailVerified?: boolean;
  status?: OutreachStatus;
  tab?: OutreachTab;
  priority?: PriorityGrade;
  saved?: "saved" | "unsaved";
  mine?: boolean;
};
export type ProfessorSort = "match" | "recent" | "recruiting" | "followup" | "contacted" | "newest";

const hasVerifiedEmailSql = sql<boolean>`exists (select 1 from ${professorEmails} e where e.professor_id = ${professors.id} and e.state = 'verified')`;

export async function listProfessors(
  userId: string,
  filters: ProfessorFilters,
  options: { sort?: ProfessorSort; limit?: number; offset?: number; now?: Date; profile?: ProfileLite | null; semantic?: { model: string; vector: number[] } | null } = {},
) {
  const now = options.now ?? new Date();
  const status = effectiveStatusSql(now);
  const where: (SQL | undefined)[] = [visibleProf(userId)];
  if (filters.q) {
    const like = `%${filters.q.replace(/[%_\\]/g, "\\$&")}%`;
    where.push(or(ilike(professors.fullName, like), ilike(professors.university, like), ilike(professors.department, like), sql`array_to_string(${professors.researchAreas}, ' ') ilike ${like}`));
  }
  if (filters.country) where.push(eq(professors.country, filters.country));
  if (filters.university) where.push(ilike(professors.university, `%${filters.university.replace(/[%_\\]/g, "\\$&")}%`));
  if (filters.topic) where.push(sql`(array_to_string(${professors.researchAreas}, ' ') ilike ${`%${filters.topic}%`} or ${professors.researchSummary} ilike ${`%${filters.topic}%`})`);
  if (filters.recruiting) where.push(isNotNull(professors.recruiting));
  if (filters.activity) where.push(eq(professors.activityLevel, filters.activity as Professor["activityLevel"]));
  if (filters.emailVerified) where.push(hasVerifiedEmailSql);
  if (filters.mine) where.push(and(eq(professors.visibility, "private"), eq(professors.createdBy, userId)));
  if (filters.saved === "saved" || filters.status || filters.tab || filters.priority) where.push(isNotNull(outreach.id));
  if (filters.saved === "unsaved") where.push(isNull(outreach.id));
  if (filters.status) where.push(sql`${status} = ${filters.status}`);
  if (filters.tab) where.push(sql`${status} in (${sql.join(TAB_STATUSES[filters.tab].map((s) => sql`${s}`), sql`, `)})`);
  if (filters.priority) where.push(eq(outreach.priority, filters.priority));

  const semantic = options.semantic ?? null;
  const similarity = semantic
    ? sql<number | null>`(select 1 - (em.embedding <=> ${JSON.stringify(padTo(semantic.vector))}::vector) from ${embeddings} em where em.entity_type = 'professor' and em.entity_id = ${professors.id} and em.model = ${semantic.model} limit 1)`
    : sql<number | null>`null::float`;

  const order =
    options.sort === "recent"
      ? [sql`${professors.recentPaperCount} desc nulls last`, desc(professors.updatedAt)]
      : options.sort === "recruiting"
        ? [sql`(${professors.recruiting} is null)`, desc(professors.updatedAt)]
        : options.sort === "followup"
          ? [sql`${outreach.followUpAt} asc nulls last`]
          : options.sort === "contacted"
            ? [sql`${outreach.lastContactedAt} desc nulls last`]
            : options.sort === "match" && semantic
              ? [sql`${similarity} desc nulls last`]
              : [desc(professors.updatedAt)];
  const keywordSort = options.sort === "match" && !semantic && options.profile;
  const limit = options.limit ?? 30;
  const offset = options.offset ?? 0;

  const rows = await db
    .select({
      prof: professors,
      outreachId: outreach.id,
      status,
      priority: outreach.priority,
      followUpAt: outreach.followUpAt,
      lastContactedAt: outreach.lastContactedAt,
      fitReason: outreach.fitReason,
      hasVerifiedEmail: hasVerifiedEmailSql,
      similarity,
    })
    .from(professors)
    .leftJoin(outreach, and(eq(outreach.professorId, professors.id), eq(outreach.userId, userId)))
    .where(and(...where))
    .orderBy(...order)
    .limit(keywordSort ? 500 : limit + 1)
    .offset(keywordSort ? 0 : offset);

  const mapped = rows.map((r) => ({
    ...r,
    status: r.outreachId ? r.status : null,
    similarity: r.similarity === null ? null : Number(r.similarity),
    fit: options.profile
      ? professorFit(
          options.profile,
          {
            researchAreas: r.prof.researchAreas,
            summary: r.prof.researchSummary,
            workTitles: [],
            scholarTopics: [],
            recruitingQuote: r.prof.recruiting?.quote ?? null,
            activity: r.prof.activityLevel,
            emeritus: r.prof.emeritus,
          },
          r.similarity === null ? null : Number(r.similarity),
        )
      : null,
  }));
  if (keywordSort) {
    mapped.sort((a, b) => (b.fit?.score ?? 0) - (a.fit?.score ?? 0));
    const page = mapped.slice(offset, offset + limit + 1);
    return { rows: page.slice(0, limit), hasMore: page.length > limit };
  }
  return { rows: mapped.slice(0, limit), hasMore: mapped.length > limit };
}
export type ProfessorListRow = Awaited<ReturnType<typeof listProfessors>>["rows"][number];

function padTo(v: number[]): number[] {
  return v.length >= 1536 ? v.slice(0, 1536) : [...v, ...new Array<number>(1536 - v.length).fill(0)];
}

export async function getProfessor(userId: string, id: string, opts: { isAdmin?: boolean } = {}) {
  const [prof] = await db
    .select()
    .from(professors)
    .where(and(eq(professors.id, id), opts.isAdmin ? isNull(professors.mergedInto) : visibleProf(userId)))
    .limit(1);
  if (!prof) return null;
  const [emails, works, [own]] = await Promise.all([
    db.select().from(professorEmails).where(eq(professorEmails.professorId, id)).orderBy(asc(professorEmails.createdAt)),
    db.select().from(publicationsCache).where(eq(publicationsCache.professorId, id)).orderBy(sql`${publicationsCache.year} desc nulls last`).limit(50),
    db.select().from(outreach).where(and(eq(outreach.professorId, id), eq(outreach.userId, userId))).limit(1),
  ]);
  // Emails users typed in for their own outreach are visible only to them.
  const visibleEmails = emails.filter((e) => !e.addedBy || e.addedBy === userId || opts.isAdmin);
  const [events, drafts] = own
    ? await Promise.all([
        db.select().from(outreachEvents).where(eq(outreachEvents.outreachId, own.id)).orderBy(desc(outreachEvents.at)).limit(200),
        db.select().from(emailDrafts).where(and(eq(emailDrafts.userId, userId), eq(emailDrafts.professorId, id))).orderBy(desc(emailDrafts.updatedAt)).limit(50),
      ])
    : [[], []];
  return {
    prof,
    emails: visibleEmails,
    works,
    outreach: own ? { ...own, status: effectiveStatus(own.status, own.followUpAt) } : null,
    events,
    drafts,
  };
}
export type ProfessorDetail = NonNullable<Awaited<ReturnType<typeof getProfessor>>>;

export async function getProfessorHistory(id: string) {
  return db.select().from(professorHistory).where(eq(professorHistory.professorId, id)).orderBy(desc(professorHistory.createdAt)).limit(100);
}

/** Professors like this one: same lab, co-authors in the catalog, and shared research areas. */
export async function relatedProfessors(userId: string, prof: Professor, coauthorNames: string[], semantic?: { model: string; vector: number[] } | null) {
  const base = and(visibleProf(userId), ne(professors.id, prof.id));
  const sameLab = prof.lab
    ? await db
        .select()
        .from(professors)
        .where(and(base, ilike(professors.lab, prof.lab), sql`${professors.university} = ${prof.university}`))
        .limit(10)
    : [];
  const names = coauthorNames.slice(0, 40);
  const coauthors = names.length
    ? (await db
        .select()
        .from(professors)
        .where(and(base, or(...names.map((n) => sql`${professors.fullName} % ${n}`))))
        .limit(40)).filter((p) => names.some((n) => namesMatch(n, p.fullName)))
    : [];
  let similar: Professor[] = [];
  if (semantic) {
    const rows = await db
      .select({ prof: professors })
      .from(professors)
      .innerJoin(embeddings, and(eq(embeddings.entityType, "professor"), eq(embeddings.entityId, professors.id), eq(embeddings.model, semantic.model)))
      .where(base)
      .orderBy(sql`${embeddings.embedding} <=> ${JSON.stringify(padTo(semantic.vector))}::vector`)
      .limit(8);
    similar = rows.map((r) => r.prof);
  } else if (prof.researchAreas.length) {
    similar = await db
      .select()
      .from(professors)
      .where(and(base, sql`${professors.researchAreas} && ${sql.param(prof.researchAreas)}::text[]`))
      .orderBy(sql`cardinality(array(select unnest(${professors.researchAreas}) intersect select unnest(${sql.param(prof.researchAreas)}::text[]))) desc`)
      .limit(8);
  }
  return { sameLab, coauthors: coauthors.slice(0, 10), similar };
}

// --- Writing catalog records -----------------------------------------------------------------------------------

const HISTORY_FIELDS = ["fullName", "title", "university", "department", "lab", "profileUrl", "recruiting", "doNotEmail", "emeritus", "activityLevel"] as const;

function sameValue(a: unknown, b: unknown) {
  const norm = (v: unknown) => (v instanceof Date ? v.toISOString() : (v ?? null));
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
}

function mergeSources(a: EvidenceSource[], b: EvidenceSource[]): EvidenceSource[] {
  const map = new Map<string, EvidenceSource>();
  for (const s of [...a, ...b]) map.set(`${s.url}|${s.field}|${s.quote}`, s);
  return [...map.values()].slice(-60);
}

function isUniqueViolation(error: unknown) {
  return (error as { code?: string }).code === "23505" || (error as { cause?: { code?: string } }).cause?.code === "23505";
}

/** Find the catalog record for this person: same key, same page, same scholarly ID, or the same name at the university they moved from. */
export async function findCatalogProfessor(data: Pick<ProfessorData, "fullName" | "university" | "profileUrl" | "openalexId" | "orcid" | "movedFrom">): Promise<Professor | null> {
  const key = professorDedupKey(data.fullName, data.university);
  const conds: SQL[] = [eq(professors.dedupKey, key), eq(professors.urlKey, urlKey(data.profileUrl))];
  if (data.openalexId) conds.push(eq(professors.openalexId, data.openalexId));
  if (data.orcid) conds.push(eq(professors.orcid, data.orcid));
  if (data.movedFrom) conds.push(eq(professors.dedupKey, professorDedupKey(data.fullName, data.movedFrom)));
  const rows = await db
    .select()
    .from(professors)
    .where(and(eq(professors.visibility, "catalog"), isNull(professors.mergedInto), or(...conds)))
    .limit(5);
  // A shared URL (a department directory) is not proof of identity: the name must match too.
  return rows.find((r) => namesMatch(r.fullName, data.fullName)) ?? null;
}

/**
 * Insert into the shared catalog, or refresh the existing record. Repeat runs
 * never duplicate; a confirmed move updates the university, keeps the old one in
 * the affiliation history, and marks the old emails outdated (SPEC §G.2).
 */
export async function upsertCatalogProfessor(
  data: ProfessorData,
  emails: EmailIn[],
  works: Work[],
  opts: { via: CreatedVia; actorId: string | null; source?: string },
): Promise<{ id: string; created: boolean }> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const existing = await findCatalogProfessor(data);
    if (existing) {
      await refreshProfessor(existing, data, emails, works, opts);
      return { id: existing.id, created: false };
    }
    try {
      const id = await db.transaction(async (tx) => {
        const [row] = await tx
          .insert(professors)
          .values({
            ...data,
            dedupKey: professorDedupKey(data.fullName, data.university),
            urlKey: urlKey(data.profileUrl),
            createdVia: opts.via,
            createdBy: opts.actorId,
            visibility: "catalog",
          })
          .returning({ id: professors.id });
        await writeEmails(tx as unknown as typeof db, row.id, emails, null);
        await writeWorks(tx as unknown as typeof db, row.id, works);
        return row.id;
      });
      return { id, created: true };
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
    }
  }
  throw new ProfessorError("This professor could not be saved. Try again.");
}

async function refreshProfessor(existing: Professor, data: ProfessorData, emails: EmailIn[], works: Work[], opts: { actorId: string | null; source?: string }) {
  const patch: Partial<NewProfessor> = { updatedAt: new Date() };
  const history: (typeof professorHistory.$inferInsert)[] = [];
  for (const [key, value] of Object.entries(data) as [keyof ProfessorData, unknown][]) {
    if (key === "sources" || key === "affiliationHistory" || key === "movedFrom") continue;
    const empty = value === null || value === undefined || value === "" || value === "unknown" || (Array.isArray(value) && value.length === 0);
    if (empty) continue;
    if (sameValue(existing[key as keyof Professor], value)) continue;
    (patch as Record<string, unknown>)[key] = value;
    if ((HISTORY_FIELDS as readonly string[]).includes(key)) {
      history.push({ professorId: existing.id, field: key, oldValue: existing[key as keyof Professor] as never, newValue: value as never, source: opts.source ?? null, actorId: opts.actorId });
    }
  }
  const moved = !sameUniversity(existing.university, data.university);
  if (moved) {
    const record: AffiliationRecord = { university: existing.university, country: existing.country, until: String(new Date().getUTCFullYear()), source: opts.source ?? null, recordedAt: new Date().toISOString() };
    patch.affiliationHistory = [...existing.affiliationHistory, record];
    patch.movedFrom = data.movedFrom ?? existing.university;
    patch.dedupKey = professorDedupKey(data.fullName, data.university);
  }
  patch.sources = mergeSources(existing.sources, data.sources ?? []);
  const apply = async (p: Partial<NewProfessor>) =>
    db.transaction(async (tx) => {
      await tx.update(professors).set(p).where(eq(professors.id, existing.id));
      await writeEmails(tx as unknown as typeof db, existing.id, emails, moved ? existing.university : null);
      if (works.length) await writeWorks(tx as unknown as typeof db, existing.id, works);
      if (history.length) await tx.insert(professorHistory).values(history);
    });
  try {
    await apply(patch);
  } catch (error) {
    // Another record already holds the new key: keep the old key; an admin can merge them.
    if (!isUniqueViolation(error)) throw error;
    delete patch.dedupKey;
    await apply(patch);
  }
}

/**
 * Add or upgrade emails. A newly verified address stays verified; after a move,
 * every address not re-seen on the new university's pages becomes outdated.
 */
async function writeEmails(tx: typeof db, professorId: string, emails: EmailIn[], movedFrom: string | null) {
  const existing = await tx.select().from(professorEmails).where(eq(professorEmails.professorId, professorId));
  const now = new Date();
  for (const e of emails) {
    const prev = existing.find((x) => x.email.toLowerCase() === e.email.toLowerCase());
    if (!prev) {
      await tx.insert(professorEmails).values({ professorId, email: e.email, state: e.state, sourceUrl: e.sourceUrl, checkedAt: now }).onConflictDoNothing();
    } else if (prev.state !== e.state && (e.state === "verified" || e.state === "outdated" || prev.state !== "verified")) {
      await tx.update(professorEmails).set({ state: e.state, sourceUrl: e.sourceUrl ?? prev.sourceUrl, checkedAt: now }).where(eq(professorEmails.id, prev.id));
    } else {
      await tx.update(professorEmails).set({ checkedAt: now }).where(eq(professorEmails.id, prev.id));
    }
  }
  if (movedFrom) {
    const keep = new Set(emails.filter((e) => e.state === "verified").map((e) => e.email.toLowerCase()));
    const stale = existing.filter((x) => x.state !== "outdated" && !x.addedBy && !keep.has(x.email.toLowerCase())).map((x) => x.id);
    if (stale.length) await tx.update(professorEmails).set({ state: "outdated", checkedAt: now }).where(inArray(professorEmails.id, stale));
  }
}

async function writeWorks(tx: typeof db, professorId: string, works: Work[]) {
  for (const w of works.slice(0, 50)) {
    if (!w.title || !w.externalId) continue;
    await tx
      .insert(publicationsCache)
      .values({ professorId, source: w.source, externalId: w.externalId.slice(0, 200), title: w.title.slice(0, 500), year: w.year, venue: w.venue?.slice(0, 300) ?? null, url: w.url, coauthors: w.coauthors })
      .onConflictDoUpdate({
        target: [publicationsCache.professorId, publicationsCache.source, publicationsCache.externalId],
        set: { title: w.title.slice(0, 500), year: w.year, venue: w.venue?.slice(0, 300) ?? null, url: w.url, coauthors: w.coauthors, fetchedAt: new Date() },
      });
  }
}

export function formToProfessorData(form: ProfessorForm): ProfessorData {
  const n = (v: string) => (v === "" ? null : v);
  return {
    fullName: form.fullName,
    university: form.university,
    profileUrl: form.profileUrl,
    title: form.title,
    department: n(form.department),
    lab: n(form.lab),
    labUrl: n(form.labUrl),
    country: n(form.country),
    city: n(form.city),
    researchAreas: form.researchAreas,
    researchSummary: n(form.researchSummary),
    supervisionLanguages: form.supervisionLanguages,
    applicationInstructions: n(form.applicationInstructions),
    doNotEmail: form.doNotEmail,
  };
}

/**
 * Check typed emails against the profile page: an address that appears there
 * exactly becomes verified; otherwise it is kept as unverified (SPEC §G.7).
 */
async function verifyTypedEmails(emails: string[], profileUrl: string, readPage: ReadPage): Promise<EmailIn[]> {
  if (!emails.length) return [];
  const page = await readPage(profileUrl);
  return emails.map((email) => {
    const seen = page.ok && (page.emails?.includes(email) || page.text.includes(email));
    return { email, state: seen ? ("verified" as const) : ("unverified" as const), sourceUrl: seen ? (page.ok ? page.finalUrl : profileUrl) : null };
  });
}

export async function createPrivateProfessor(userId: string, form: ProfessorForm, readPage: ReadPage = createPageReader(), opts: { via?: "user" | "import" } = {}): Promise<{ id: string; existed: boolean }> {
  const data = formToProfessorData(form);
  const key = professorDedupKey(data.fullName, data.university);
  const [dupe] = await db
    .select({ id: professors.id })
    .from(professors)
    .where(and(eq(professors.visibility, "private"), eq(professors.createdBy, userId), eq(professors.dedupKey, key), isNull(professors.mergedInto)))
    .limit(1);
  if (dupe) return { id: dupe.id, existed: true };
  const catalog = await findCatalogProfessor({ ...data, openalexId: null, orcid: null, movedFrom: null });
  if (catalog) return { id: catalog.id, existed: true };
  const emails = await verifyTypedEmails(form.emails, form.profileUrl, readPage);
  try {
    const id = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(professors)
        .values({ ...data, dedupKey: key, urlKey: urlKey(data.profileUrl), createdVia: opts.via ?? "user", createdBy: userId, visibility: "private", verificationStatus: "unverified" })
        .returning({ id: professors.id });
      await writeEmails(tx as unknown as typeof db, row.id, emails, null);
      return row.id;
    });
    return { id, existed: false };
  } catch (error) {
    if (isUniqueViolation(error)) throw new ProfessorError("You already added this professor.");
    throw error;
  }
}

export async function updateProfessorFromForm(row: Professor, form: ProfessorForm, actorId: string, source: string, readPage: ReadPage = createPageReader()): Promise<void> {
  const data = formToProfessorData(form);
  const history: (typeof professorHistory.$inferInsert)[] = [];
  for (const key of HISTORY_FIELDS) {
    if (key in data && !sameValue(row[key], (data as Record<string, unknown>)[key])) {
      history.push({ professorId: row.id, field: key, oldValue: row[key] as never, newValue: (data as Record<string, unknown>)[key] as never, source, actorId });
    }
  }
  const known = new Set((await db.select({ e: professorEmails.email }).from(professorEmails).where(eq(professorEmails.professorId, row.id))).map((r) => r.e.toLowerCase()));
  const newEmails = await verifyTypedEmails(
    form.emails.filter((e) => !known.has(e.toLowerCase())),
    form.profileUrl,
    readPage,
  );
  try {
    await db.transaction(async (tx) => {
      await tx
        .update(professors)
        .set({ ...data, dedupKey: professorDedupKey(data.fullName, data.university), urlKey: urlKey(data.profileUrl), updatedAt: new Date() })
        .where(eq(professors.id, row.id));
      await writeEmails(tx as unknown as typeof db, row.id, newEmails, null);
      if (history.length) await tx.insert(professorHistory).values(history);
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new ProfessorError("Another record already has this name and university.");
    throw error;
  }
}

export async function updatePrivateProfessor(userId: string, id: string, form: ProfessorForm, readPage?: ReadPage): Promise<void> {
  const [row] = await db
    .select()
    .from(professors)
    .where(and(eq(professors.id, id), eq(professors.visibility, "private"), eq(professors.createdBy, userId), isNull(professors.mergedInto)))
    .limit(1);
  if (!row) throw new ProfessorError("You can only edit professors you added yourself.");
  await updateProfessorFromForm(row, form, userId, "edited by you", readPage);
}

export async function deletePrivateProfessor(userId: string, id: string): Promise<boolean> {
  const rows = await db
    .delete(professors)
    .where(and(eq(professors.id, id), eq(professors.visibility, "private"), eq(professors.createdBy, userId)))
    .returning({ id: professors.id });
  return rows.length > 0;
}

/**
 * A user adds an address with the page where it appears (SPEC §G.6 step 1). It
 * is stored only if the page really shows it, exactly as written.
 */
export async function addEmailWithSource(userId: string, professorId: string, email: string, sourceUrl: string, readPage: ReadPage = createPageReader()): Promise<EmailIn> {
  const found = await getProfessor(userId, professorId);
  if (!found) throw new ProfessorError("This professor is not available.");
  const page = await readPage(sourceUrl);
  if (!page.ok) throw new ProfessorError(`That page could not be read: ${page.message}`);
  if (!(page.emails?.includes(email) || page.text.includes(email))) throw new ProfessorError("That address does not appear on the page exactly as typed.");
  if (!textContains(page.text, found.prof.fullName.split(" ").slice(-1)[0])) throw new ProfessorError("The page does not mention this professor.");
  const state: EmailState = "verified";
  const [prev] = await db
    .select({ id: professorEmails.id })
    .from(professorEmails)
    .where(and(eq(professorEmails.professorId, professorId), sql`lower(${professorEmails.email}) = ${email.toLowerCase()}`))
    .limit(1);
  if (prev) await db.update(professorEmails).set({ state, sourceUrl: page.finalUrl, checkedAt: new Date() }).where(eq(professorEmails.id, prev.id));
  else await db.insert(professorEmails).values({ professorId, email, state, sourceUrl: page.finalUrl, checkedAt: new Date(), addedBy: found.prof.visibility === "private" ? userId : null });
  return { email, state, sourceUrl: page.finalUrl };
}

// --- Outreach tracking -----------------------------------------------------------------------------------------

export async function followUpDays(userId: string): Promise<number> {
  const days = (await getProfile(userId)).preferences.followUpDays;
  return typeof days === "number" && days >= 1 && days <= 120 ? days : FOLLOW_UP_DAYS_DEFAULT;
}

async function event(outreachId: string, kind: (typeof outreachEvents.$inferInsert)["kind"], payload: Record<string, unknown>, at = new Date()) {
  await db.insert(outreachEvents).values({ outreachId, kind, payload, at });
}

/** Save to the user's outreach (SPEC §E.4: professors start in "To contact"). Never duplicates. */
export async function saveProfessor(userId: string, professorId: string, extra: { priority?: PriorityGrade | null; fitReason?: string | null } = {}): Promise<{ outreachId: string; already: boolean }> {
  const found = await getProfessor(userId, professorId);
  if (!found) throw new ProfessorError("This professor is not available.");
  if (found.outreach) return { outreachId: found.outreach.id, already: true };
  const [row] = await db
    .insert(outreach)
    .values({ userId, professorId, priority: extra.priority ?? null, fitReason: extra.fitReason?.slice(0, 500) ?? null })
    .onConflictDoNothing()
    .returning({ id: outreach.id });
  if (!row) {
    const [again] = await db
      .select({ id: outreach.id })
      .from(outreach)
      .where(and(eq(outreach.userId, userId), eq(outreach.professorId, professorId)));
    return { outreachId: again.id, already: true };
  }
  await event(row.id, "status", { to: "to_contact" });
  return { outreachId: row.id, already: false };
}

async function ownOutreach(userId: string, outreachId: string): Promise<Outreach> {
  const [row] = await db
    .select()
    .from(outreach)
    .where(and(eq(outreach.id, outreachId), eq(outreach.userId, userId)))
    .limit(1);
  if (!row) throw new ProfessorError("This professor is not in your outreach list.");
  return row;
}

export async function unsaveProfessor(userId: string, outreachId: string): Promise<void> {
  await ownOutreach(userId, outreachId);
  await db.delete(outreach).where(and(eq(outreach.id, outreachId), eq(outreach.userId, userId)));
}

/** Changing status moves the professor to the tab that holds it (SPEC §G.4). */
export async function setOutreachStatus(userId: string, outreachId: string, status: OutreachStatus, note = ""): Promise<{ status: OutreachStatus; tab: OutreachTab }> {
  const row = await ownOutreach(userId, outreachId);
  const now = new Date();
  const patch: Partial<typeof outreach.$inferInsert> = { status, updatedAt: now };
  // Moving to "contacted" by hand starts the follow-up clock if none is set.
  if (status === "contacted" && (!row.followUpAt || row.status !== "contacted")) {
    patch.lastContactedAt = row.lastContactedAt ?? now;
    patch.followUpAt = new Date(now.getTime() + (await followUpDays(userId)) * DAY);
  }
  if (status === "follow_up_due") {
    patch.status = "contacted";
    patch.followUpAt = now;
  }
  await db.update(outreach).set(patch).where(eq(outreach.id, outreachId));
  await event(outreachId, "status", { from: row.status, to: status, ...(note ? { note } : {}) });
  return { status, tab: tabOf(status) };
}

export async function updateOutreach(userId: string, outreachId: string, input: { priority: PriorityGrade | ""; followUpAt: string; nextAction: string; notes: string }): Promise<void> {
  await ownOutreach(userId, outreachId);
  await db
    .update(outreach)
    .set({
      priority: input.priority || null,
      followUpAt: input.followUpAt ? new Date(`${input.followUpAt}T09:00:00Z`) : null,
      nextAction: input.nextAction || null,
      notes: input.notes || null,
      updatedAt: new Date(),
    })
    .where(eq(outreach.id, outreachId));
}
export type { OutreachUpdateInput };

export async function addOutreachNote(userId: string, outreachId: string, text: string): Promise<void> {
  await ownOutreach(userId, outreachId);
  await event(outreachId, "note", { text });
}

/** Record a reply the user received; the user picks the outcome (never applied silently). */
export async function recordReply(userId: string, outreachId: string, input: { at: string; summary: string; outcome: Exclude<ReplyInput["outcome"], undefined> }): Promise<void> {
  const row = await ownOutreach(userId, outreachId);
  const at = input.at ? new Date(input.at) : new Date();
  await event(outreachId, input.outcome === "bounced" ? "bounce" : "reply", { summary: input.summary, outcome: input.outcome }, at);
  await db
    .update(outreach)
    .set({ status: input.outcome, followUpAt: input.outcome === "bounced" ? null : row.followUpAt, updatedAt: new Date() })
    .where(eq(outreach.id, outreachId));
  await event(outreachId, "status", { from: row.status, to: input.outcome });
}

/**
 * Mark Sent (SPEC §G.6 step 5): freezes a snapshot, sets "contacted" and the
 * follow-up date (sent + the user's follow-up days, 14 by default).
 */
export async function markSent(userId: string, professorId: string, input: Required<Pick<MarkSentInput, "to" | "subject" | "body">> & { sentAt: string; attachments: string[] }, draftId?: string | null) {
  const found = await getProfessor(userId, professorId);
  if (!found) throw new ProfessorError("This professor is not available.");
  const { outreachId } = found.outreach ? { outreachId: found.outreach.id } : await saveProfessor(userId, professorId);
  const row = await ownOutreach(userId, outreachId);
  const sentAt = input.sentAt ? new Date(input.sentAt) : new Date();
  if (Number.isNaN(sentAt.getTime())) throw new ProfessorError("Pick a valid date and time.");
  const followUpAt = new Date(sentAt.getTime() + (await followUpDays(userId)) * DAY);
  const earlyStage = ["to_contact", "drafting", "contacted", "follow_up_due", "no_response"].includes(row.status);
  await db.transaction(async (tx) => {
    if (draftId) {
      const [draft] = await tx
        .select()
        .from(emailDrafts)
        .where(and(eq(emailDrafts.id, draftId), eq(emailDrafts.userId, userId)))
        .limit(1);
      if (!draft) throw new ProfessorError("This draft is not available.");
      if (draft.sentAt) throw new ProfessorError("This draft was already marked as sent.");
      await tx
        .update(emailDrafts)
        .set({ sentAt, sentTo: input.to, subject: input.subject, body: input.body, attachments: input.attachments, updatedAt: new Date() })
        .where(eq(emailDrafts.id, draftId));
    }
    await tx
      .update(outreach)
      .set({ status: earlyStage ? "contacted" : row.status, lastContactedAt: sentAt, followUpAt: earlyStage ? followUpAt : row.followUpAt, updatedAt: new Date() })
      .where(eq(outreach.id, outreachId));
    await tx.insert(outreachEvents).values({
      outreachId,
      kind: "sent",
      at: sentAt,
      payload: { to: input.to, subject: input.subject, body: input.body, attachments: input.attachments, draftId: draftId ?? null },
    });
    if (earlyStage && row.status !== "contacted") await tx.insert(outreachEvents).values({ outreachId, kind: "status", payload: { from: row.status, to: "contacted" } });
  });
  return { outreachId, followUpAt };
}

/** SPEC §G.4: 3 unanswered emails with the last over 30 days ago → suggest "no response". */
export function suggestNoResponse(status: OutreachStatus, events: { kind: string; at: Date }[], now = new Date()): boolean {
  if (!["contacted", "follow_up_due"].includes(status)) return false;
  const lastReply = Math.max(0, ...events.filter((e) => e.kind === "reply").map((e) => e.at.getTime()));
  const sent = events.filter((e) => e.kind === "sent" && e.at.getTime() > lastReply);
  if (sent.length < NO_RESPONSE_AFTER_EMAILS) return false;
  const last = Math.max(...sent.map((e) => e.at.getTime()));
  return now.getTime() - last > NO_RESPONSE_AFTER_DAYS * DAY;
}

export async function outreachCounts(userId: string, now = new Date()): Promise<Record<OutreachTab, number> & { followUpDue: number }> {
  const status = effectiveStatusSql(now);
  const rows = await db
    .select({ status, n: sql<number>`count(*)::int` })
    .from(outreach)
    .where(eq(outreach.userId, userId))
    // By position: the timestamp is a separate bind parameter in SELECT and GROUP BY,
    // so Postgres would not see the two expressions as equal.
    .groupBy(sql`1`);
  const out = { to_contact: 0, contacted: 0, replied: 0, closed: 0, followUpDue: 0 };
  for (const r of rows) {
    out[tabOf(r.status)] += r.n;
    if (r.status === "follow_up_due") out.followUpDue += r.n;
  }
  return out;
}

/** Follow-ups due (dashboard "Follow-ups due", SPEC §E.1). */
export async function followUpsDue(userId: string, now = new Date(), limit = 5) {
  return db
    .select({ outreachId: outreach.id, professorId: professors.id, name: professors.fullName, university: professors.university, followUpAt: outreach.followUpAt })
    .from(outreach)
    .innerJoin(professors, eq(professors.id, outreach.professorId))
    .where(and(eq(outreach.userId, userId), eq(outreach.status, "contacted"), sql`${outreach.followUpAt} <= ${ts(now)}`))
    .orderBy(asc(outreach.followUpAt))
    .limit(limit);
}

/** Upcoming follow-up dates for the deadlines page (SPEC §N.1). */
export async function followUpDates(userId: string, since: Date) {
  return db
    .select({ outreachId: outreach.id, professorId: professors.id, name: professors.fullName, followUpAt: outreach.followUpAt })
    .from(outreach)
    .innerJoin(professors, eq(professors.id, outreach.professorId))
    .where(and(eq(outreach.userId, userId), eq(outreach.status, "contacted"), isNotNull(outreach.followUpAt), sql`${outreach.followUpAt} >= ${ts(since)}`))
    .orderBy(asc(outreach.followUpAt))
    .limit(200);
}

/**
 * People this user has already written to (Mark Sent, a contacted status, or later),
 * so discovery shows "already contacted on <date>" instead of suggesting them again.
 */
export async function contactedPeople(userId: string) {
  return db
    .select({
      professorId: professors.id,
      fullName: professors.fullName,
      university: professors.university,
      movedFrom: professors.movedFrom,
      dedupKey: professors.dedupKey,
      lastContactedAt: outreach.lastContactedAt,
      updatedAt: outreach.updatedAt,
    })
    .from(outreach)
    .innerJoin(professors, eq(professors.id, outreach.professorId))
    .where(and(eq(outreach.userId, userId), or(isNotNull(outreach.lastContactedAt), inArray(outreach.status, CONTACTED_STATUSES as OutreachStatus[]))));
}

export function findContacted(
  people: Awaited<ReturnType<typeof contactedPeople>>,
  candidate: { fullName: string; university: string; movedFrom?: string | null },
): { professorId: string; at: Date } | null {
  const hit = people.find(
    (p) =>
      namesMatch(p.fullName, candidate.fullName) &&
      [p.university, p.movedFrom].some((u) => u && (sameUniversity(u, candidate.university) || (candidate.movedFrom && sameUniversity(u, candidate.movedFrom)))),
  );
  return hit ? { professorId: hit.professorId, at: hit.lastContactedAt ?? hit.updatedAt } : null;
}

export async function dismissProfessorKey(userId: string, dedup: string, reason: string | null) {
  await dismissKey(userId, dismissKeyFor(dedup), reason);
}

export async function dismissedProfessorKeys(userId: string): Promise<Set<string>> {
  const all = await dismissedKeys(userId);
  return new Set([...all].filter((k) => k.startsWith("prof:")).map((k) => k.slice(5)));
}

/** All outreach rows for CSV export. */
export async function outreachForExport(userId: string, now = new Date()) {
  const status = effectiveStatusSql(now);
  return db
    .select({
      name: professors.fullName,
      university: professors.university,
      country: professors.country,
      department: professors.department,
      areas: professors.researchAreas,
      profileUrl: professors.profileUrl,
      status,
      priority: outreach.priority,
      lastContactedAt: outreach.lastContactedAt,
      followUpAt: outreach.followUpAt,
      nextAction: outreach.nextAction,
      email: sql<string | null>`(select e.email from ${professorEmails} e where e.professor_id = ${professors.id} and e.state = 'verified' order by e.created_at limit 1)`,
      sentCount: sql<number>`(select count(*)::int from ${outreachEvents} ev where ev.outreach_id = ${outreach.id} and ev.kind = 'sent')`,
    })
    .from(outreach)
    .innerJoin(professors, eq(professors.id, outreach.professorId))
    .where(eq(outreach.userId, userId))
    .orderBy(asc(professors.fullName));
}
