import "server-only";
import { and, arrayOverlaps, asc, desc, eq, gte, ilike, inArray, isNotNull, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  applicationEvents,
  opportunities,
  opportunityDeadlines,
  opportunityDismissals,
  opportunityHistory,
  personalDeadlines,
  savedOpportunities,
  type EvidenceSource,
} from "@/lib/db/schema";
import {
  CLOSED_STATUSES,
  CLOSING_SOON_DAYS_DEFAULT,
  DEFAULT_CHECKLIST,
  columnOf,
  type ApplicationStatus,
  type CreatedVia,
  type OpenState,
  type Priority,
} from "./constants";
import { localToInstant, openState } from "./dates";
import { fitScore, type ProfileLite } from "./fit";
import { dedupKey, urlKey } from "./normalize";
import type { OpportunityFormData } from "./schemas";

export type Opportunity = typeof opportunities.$inferSelect;
type NewOpportunity = typeof opportunities.$inferInsert;
export type SavedOpportunity = typeof savedOpportunities.$inferSelect;
export type DeadlineIn = { label: string | null; dueAt: Date; sourceText: string | null };

export class OpportunityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OpportunityError";
  }
}

// --- SQL helpers ---------------------------------------------------------------------------

const ts = (d: Date) => sql`${d.toISOString()}::timestamptz`;

/** Next future deadline (SQL), correlated to the outer opportunities row. */
export function nextDeadlineSql(now: Date) {
  return sql<Date | null>`(select min(d.due_at) from ${opportunityDeadlines} d where d.opportunity_id = ${opportunities.id} and d.due_at >= ${ts(now)})`;
}

/** SPEC §F.3 in SQL; mirrors `openState()` in dates.ts (tested against each other). */
export function openStateSql(now: Date, closingSoonDays = CLOSING_SOON_DAYS_DEFAULT) {
  const any = sql`exists (select 1 from ${opportunityDeadlines} d where d.opportunity_id = ${opportunities.id})`;
  const next = nextDeadlineSql(now);
  return sql<OpenState>`(case
    when ${opportunities.opensAt} is null and not ${opportunities.rolling} and not ${any} then 'unknown'
    when ${opportunities.opensAt} > ${ts(now)} then 'upcoming'
    when ${next} is not null then (case when ${next} <= ${ts(now)} + make_interval(days => ${closingSoonDays}) then 'closing_soon' else 'open' end)
    when ${opportunities.rolling} then 'open'
    when ${any} then 'closed'
    else 'unknown' end)`;
}

/** Catalog items plus the user's own private items, never merged-away records. */
export function visibleTo(userId: string): SQL {
  return and(isNull(opportunities.mergedInto), or(eq(opportunities.visibility, "catalog"), eq(opportunities.createdBy, userId)))!;
}

// --- Reading -------------------------------------------------------------------------------

export type CatalogFilters = {
  q?: string;
  types?: string[];
  country?: string;
  degreeLevel?: string;
  topic?: string;
  funding?: string;
  states?: OpenState[];
  deadlineFrom?: Date | null;
  deadlineTo?: Date | null;
  verification?: string;
  saved?: "saved" | "unsaved" | "";
  mine?: boolean;
  minStipend?: number | null;
  eligibleFor?: { citizenships: string[] } | null;
};
export type CatalogSort = "fit" | "deadline" | "newest" | "checked" | "stipend";

export async function listOpportunities(
  userId: string,
  filters: CatalogFilters,
  options: { sort?: CatalogSort; limit?: number; offset?: number; now?: Date; profile?: ProfileLite | null; closingSoonDays?: number } = {},
) {
  const now = options.now ?? new Date();
  const state = openStateSql(now, options.closingSoonDays);
  const next = nextDeadlineSql(now);
  const where: SQL[] = [visibleTo(userId)];
  if (filters.q?.trim()) {
    const q = `%${filters.q.trim().replace(/[%_\\]/g, "\\$&")}%`;
    where.push(or(ilike(opportunities.title, q), ilike(opportunities.institution, q), ilike(opportunities.provider, q), sql`${opportunities.title} % ${filters.q.trim()}`)!);
  }
  if (filters.types?.length) where.push(inArray(opportunities.type, filters.types as Opportunity["type"][]));
  if (filters.country) where.push(eq(opportunities.country, filters.country));
  if (filters.degreeLevel) where.push(or(arrayOverlaps(opportunities.degreeLevels, [filters.degreeLevel, "any"]))!);
  if (filters.topic?.trim()) {
    const t = `%${filters.topic.trim().replace(/[%_\\]/g, "\\$&")}%`;
    where.push(or(sql`array_to_string(${opportunities.topics}, ' ') ilike ${t}`, ilike(opportunities.title, t), ilike(opportunities.description, t))!);
  }
  if (filters.funding) where.push(eq(opportunities.fundingType, filters.funding as Opportunity["fundingType"]));
  if (filters.minStipend) where.push(gte(opportunities.stipendAmount, filters.minStipend));
  if (filters.verification) where.push(eq(opportunities.verificationStatus, filters.verification as Opportunity["verificationStatus"]));
  if (filters.states?.length) where.push(sql`${state} in (${sql.join(filters.states.map((s) => sql`${s}`), sql`, `)})`);
  if (filters.deadlineFrom || filters.deadlineTo) {
    const conds = [sql`d.opportunity_id = ${opportunities.id}`];
    if (filters.deadlineFrom) conds.push(sql`d.due_at >= ${ts(filters.deadlineFrom)}`);
    if (filters.deadlineTo) conds.push(sql`d.due_at <= ${ts(filters.deadlineTo)}`);
    where.push(sql`exists (select 1 from ${opportunityDeadlines} d where ${sql.join(conds, sql` and `)})`);
  }
  if (filters.mine) where.push(and(eq(opportunities.visibility, "private"), eq(opportunities.createdBy, userId))!);
  if (filters.eligibleFor) {
    const cits = filters.eligibleFor.citizenships;
    where.push(
      sql`not ((${opportunities.eligibilityScope} = 'list' and cardinality(${opportunities.eligibleCitizenships}) > 0 and not (${opportunities.eligibleCitizenships} && ${sql.param(cits)}::text[]))
        or (${opportunities.eligibilityScope} = 'domestic' and not (coalesce(${opportunities.country}, '') = any(${sql.param(cits)}::text[]))))`,
    );
  }
  const savedJoin = and(eq(savedOpportunities.opportunityId, opportunities.id), eq(savedOpportunities.userId, userId));
  if (filters.saved === "saved") where.push(isNotNull(savedOpportunities.id));
  if (filters.saved === "unsaved") where.push(isNull(savedOpportunities.id));

  const order =
    options.sort === "newest"
      ? [desc(opportunities.createdAt)]
      : options.sort === "checked"
        ? [sql`${opportunities.lastCheckedAt} desc nulls last`]
        : options.sort === "stipend"
          ? [sql`${opportunities.stipendAmount} desc nulls last`]
          : [sql`${next} asc nulls last`, desc(opportunities.createdAt)];

  const fitSort = options.sort === "fit" && options.profile;
  const limit = options.limit ?? 30;
  const offset = options.offset ?? 0;
  const rows = await db
    .select({
      opp: opportunities,
      nextDeadline: next,
      openState: state,
      savedId: savedOpportunities.id,
      savedStatus: savedOpportunities.status,
    })
    .from(opportunities)
    .leftJoin(savedOpportunities, savedJoin)
    .where(and(...where))
    .orderBy(...order)
    .limit(fitSort ? 500 : limit + 1)
    .offset(fitSort ? 0 : offset);

  const mapped = rows.map((r) => ({
    ...r,
    nextDeadline: r.nextDeadline ? new Date(r.nextDeadline) : null,
    fit: options.profile ? fitScore(options.profile, r.opp) : null,
  }));
  if (fitSort) {
    mapped.sort((a, b) => (b.fit?.score ?? 0) - (a.fit?.score ?? 0));
    const page = mapped.slice(offset, offset + limit + 1);
    return { rows: page.slice(0, limit), hasMore: page.length > limit };
  }
  return { rows: mapped.slice(0, limit), hasMore: mapped.length > limit };
}

export type OpportunityListRow = Awaited<ReturnType<typeof listOpportunities>>["rows"][number];

export async function getDeadlines(opportunityId: string) {
  return db.select().from(opportunityDeadlines).where(eq(opportunityDeadlines.opportunityId, opportunityId)).orderBy(asc(opportunityDeadlines.dueAt));
}

/** One opportunity as the user may see it, or null (also for other users' private items). */
export async function getOpportunity(userId: string, id: string, opts: { isAdmin?: boolean } = {}) {
  const [row] = await db
    .select()
    .from(opportunities)
    .where(and(eq(opportunities.id, id), opts.isAdmin ? isNull(opportunities.mergedInto) : visibleTo(userId)))
    .limit(1);
  if (!row) return null;
  const [deadlines, [saved]] = await Promise.all([
    getDeadlines(id),
    db.select().from(savedOpportunities).where(and(eq(savedOpportunities.opportunityId, id), eq(savedOpportunities.userId, userId))).limit(1),
  ]);
  return { opp: row, deadlines, saved: saved ?? null };
}

export function stateOf(opp: Pick<Opportunity, "opensAt" | "rolling">, deadlines: { dueAt: Date }[], now = new Date(), days = CLOSING_SOON_DAYS_DEFAULT) {
  return openState({ opensAt: opp.opensAt, rolling: opp.rolling, deadlines: deadlines.map((d) => d.dueAt) }, now, days);
}

export async function getHistory(opportunityId: string) {
  return db.select().from(opportunityHistory).where(eq(opportunityHistory.opportunityId, opportunityId)).orderBy(desc(opportunityHistory.createdAt)).limit(100);
}

// --- Writing catalog records -------------------------------------------------------------------

export type OpportunityData = Omit<NewOpportunity, "id" | "dedupKey" | "urlKey" | "createdAt" | "updatedAt" | "createdVia" | "createdBy" | "visibility" | "mergedInto">;

function mergeSources(a: EvidenceSource[], b: EvidenceSource[]): EvidenceSource[] {
  const map = new Map<string, EvidenceSource>();
  for (const s of [...a, ...b]) map.set(`${s.url}|${s.field}|${s.quote}`, s);
  return [...map.values()].slice(-60);
}

const HISTORY_FIELDS = ["title", "fundingType", "stipendAmount", "tuitionAmount", "opensAt", "rolling", "officialUrl", "eligibilityScope", "minGpa"] as const;

function sameValue(a: unknown, b: unknown) {
  const norm = (v: unknown) => (v instanceof Date ? v.toISOString() : v ?? null);
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
}

async function replaceDeadlines(tx: typeof db, opportunityId: string, deadlines: DeadlineIn[]) {
  await tx.delete(opportunityDeadlines).where(eq(opportunityDeadlines.opportunityId, opportunityId));
  if (deadlines.length) {
    await tx.insert(opportunityDeadlines).values(deadlines.map((d) => ({ opportunityId, label: d.label, dueAt: d.dueAt, sourceText: d.sourceText })));
  }
}

function keysFor(data: Pick<OpportunityData, "title" | "institution" | "provider" | "universityId" | "type" | "intakeYear" | "officialUrl">) {
  return { dedupKey: dedupKey(data), urlKey: urlKey(data.officialUrl) };
}

/**
 * Insert into the shared catalog, or refresh the existing record with the same
 * normalised key or official URL (SPEC §F.5: repeat runs never duplicate).
 */
export async function upsertCatalogOpportunity(
  data: OpportunityData,
  deadlines: DeadlineIn[],
  opts: { via: CreatedVia; actorId: string | null; source?: string },
): Promise<{ id: string; created: boolean }> {
  const keys = keysFor(data);
  for (let attempt = 0; attempt < 2; attempt++) {
    const [existing] = await db
      .select()
      .from(opportunities)
      .where(and(eq(opportunities.visibility, "catalog"), isNull(opportunities.mergedInto), or(eq(opportunities.dedupKey, keys.dedupKey), eq(opportunities.urlKey, keys.urlKey))))
      .limit(1);
    if (existing) {
      await refreshCatalogRecord(existing, data, deadlines, opts);
      return { id: existing.id, created: false };
    }
    try {
      const id = await db.transaction(async (tx) => {
        const [row] = await tx
          .insert(opportunities)
          .values({ ...data, ...keys, createdVia: opts.via, createdBy: opts.actorId, visibility: "catalog" })
          .returning({ id: opportunities.id });
        await replaceDeadlines(tx as unknown as typeof db, row.id, deadlines);
        return row.id;
      });
      return { id, created: true };
    } catch (error) {
      // A concurrent run inserted the same record: loop once and refresh it instead.
      if ((error as { code?: string }).code !== "23505" && (error as { cause?: { code?: string } }).cause?.code !== "23505") throw error;
    }
  }
  throw new OpportunityError("This opportunity could not be saved. Try again.");
}

async function refreshCatalogRecord(existing: Opportunity, data: OpportunityData, deadlines: DeadlineIn[], opts: { actorId: string | null; source?: string }) {
  const patch: Partial<NewOpportunity> = { updatedAt: new Date() };
  const history: (typeof opportunityHistory.$inferInsert)[] = [];
  for (const [key, value] of Object.entries(data) as [keyof OpportunityData, unknown][]) {
    if (key === "sources") continue;
    const empty = value === null || value === undefined || value === "" || value === "unknown" || (Array.isArray(value) && value.length === 0);
    if (empty) continue;
    if (sameValue(existing[key as keyof Opportunity], value)) continue;
    (patch as Record<string, unknown>)[key] = value;
    if ((HISTORY_FIELDS as readonly string[]).includes(key)) {
      history.push({ opportunityId: existing.id, field: key, oldValue: existing[key as keyof Opportunity] as never, newValue: value as never, source: opts.source ?? null, actorId: opts.actorId });
    }
  }
  patch.sources = mergeSources(existing.sources, data.sources ?? []);
  await db.transaction(async (tx) => {
    await tx.update(opportunities).set(patch).where(eq(opportunities.id, existing.id));
    if (deadlines.length) {
      const before = await tx.select().from(opportunityDeadlines).where(eq(opportunityDeadlines.opportunityId, existing.id));
      const fmt = (list: { dueAt: Date; label: string | null }[]) =>
        list
          .map((d) => `${d.label ?? ""}@${d.dueAt.toISOString()}`)
          .sort()
          .join(",");
      if (fmt(before) !== fmt(deadlines)) {
        history.push({ opportunityId: existing.id, field: "deadlines", oldValue: fmt(before) as never, newValue: fmt(deadlines) as never, source: opts.source ?? null, actorId: opts.actorId });
        await replaceDeadlines(tx as unknown as typeof db, existing.id, deadlines);
      }
    }
    if (history.length) await tx.insert(opportunityHistory).values(history);
  });
}

/** Turn the manual form into stored data (deadlines resolved in the institution's time zone). */
export function formToData(form: OpportunityFormData): { data: OpportunityData; deadlines: DeadlineIn[] } {
  const tz = form.timezone || null;
  const deadlines = form.deadlines
    .map((d) => ({ label: d.label || null, dueAt: localToInstant(d.date, d.time || null, tz), sourceText: null as string | null }))
    .filter((d): d is DeadlineIn => d.dueAt !== null);
  const n = (v: string) => (v === "" ? null : v);
  const data: OpportunityData = {
    title: form.title,
    type: form.type,
    officialUrl: form.officialUrl,
    institution: n(form.institution),
    department: n(form.department),
    lab: n(form.lab),
    provider: n(form.provider),
    country: n(form.country),
    city: n(form.city),
    timezone: tz,
    description: n(form.description),
    degreeLevels: form.degreeLevels,
    topics: form.topics,
    languages: form.languages,
    thesisMode: form.thesisMode,
    eligibilityScope: form.eligibilityScope,
    eligibleCitizenships: form.eligibilityScope === "list" ? form.eligibleCitizenships : [],
    minGpa: form.minGpa,
    minGpaScale: n(form.minGpaScale),
    eligibilityNotes: n(form.eligibilityNotes),
    fundingType: form.fundingType,
    stipendAmount: form.stipendAmount,
    stipendCurrency: n(form.stipendCurrency),
    stipendPeriod: n(form.stipendPeriod),
    tuitionAmount: form.tuitionAmount,
    tuitionCurrency: n(form.tuitionCurrency),
    tuitionPeriod: n(form.tuitionPeriod),
    applicationFee: form.applicationFee,
    applicationFeeCurrency: n(form.applicationFeeCurrency),
    opensAt: form.opensOn ? localToInstant(form.opensOn, "00:00", tz) : null,
    rolling: form.rolling,
    startTerms: form.startTerms,
    intakeYear: null,
    applicationRoute: form.applicationRoute,
    portalUrl: n(form.portalUrl),
    contactEmail: n(form.contactEmail),
    requiredDocuments: form.requiredDocuments,
    instructions: n(form.instructions),
  };
  return { data, deadlines };
}

/** A private item added by hand (SPEC §F.9). Re-adding the same one returns the existing record. */
export async function createPrivateOpportunity(userId: string, form: OpportunityFormData, opts: { via?: "user" | "import" } = {}): Promise<{ id: string; existed: boolean }> {
  const { data, deadlines } = formToData(form);
  const keys = keysFor(data);
  const [existing] = await db
    .select({ id: opportunities.id })
    .from(opportunities)
    .where(and(eq(opportunities.visibility, "private"), eq(opportunities.createdBy, userId), eq(opportunities.dedupKey, keys.dedupKey), isNull(opportunities.mergedInto)))
    .limit(1);
  if (existing) return { id: existing.id, existed: true };
  const id = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(opportunities)
      .values({ ...data, ...keys, createdVia: opts.via ?? "user", createdBy: userId, visibility: "private", verificationStatus: "unverified" })
      .returning({ id: opportunities.id });
    await replaceDeadlines(tx as unknown as typeof db, row.id, deadlines);
    return row.id;
  });
  return { id, existed: false };
}

/** Apply the full edit form to a record, with field history. Used for private items and admin edits. */
export async function updateOpportunityFromForm(row: Opportunity, form: OpportunityFormData, actorId: string, source: string): Promise<void> {
  const { data, deadlines } = formToData(form);
  const keys = keysFor(data);
  const history = HISTORY_FIELDS.filter((f) => !sameValue(row[f], data[f as keyof OpportunityData])).map((f) => ({
    opportunityId: row.id,
    field: f,
    oldValue: row[f] as never,
    newValue: data[f as keyof OpportunityData] as never,
    source,
    actorId,
  }));
  try {
    await db.transaction(async (tx) => {
      await tx
        .update(opportunities)
        .set({ ...data, ...keys, updatedAt: new Date(), linkStatus: row.officialUrl === data.officialUrl ? row.linkStatus : "unchecked" })
        .where(eq(opportunities.id, row.id));
      await replaceDeadlines(tx as unknown as typeof db, row.id, deadlines);
      if (history.length) await tx.insert(opportunityHistory).values(history);
    });
  } catch (error) {
    const code = (error as { code?: string }).code ?? (error as { cause?: { code?: string } }).cause?.code;
    if (code === "23505") throw new OpportunityError("Another record already has this title or official link. Merge the two instead.");
    throw error;
  }
}

/** Users edit only their own private items (SPEC §F.9). */
export async function updatePrivateOpportunity(userId: string, id: string, form: OpportunityFormData): Promise<void> {
  const [row] = await db
    .select()
    .from(opportunities)
    .where(and(eq(opportunities.id, id), eq(opportunities.visibility, "private"), eq(opportunities.createdBy, userId), isNull(opportunities.mergedInto)))
    .limit(1);
  if (!row) throw new OpportunityError("You can only edit opportunities you added yourself.");
  await updateOpportunityFromForm(row, form, userId, "edited by you");
}

export async function deletePrivateOpportunity(userId: string, id: string): Promise<boolean> {
  const rows = await db
    .delete(opportunities)
    .where(and(eq(opportunities.id, id), eq(opportunities.visibility, "private"), eq(opportunities.createdBy, userId)))
    .returning({ id: opportunities.id });
  return rows.length > 0;
}

// --- Tracking -----------------------------------------------------------------------------------

async function nextPosition(userId: string, status: ApplicationStatus): Promise<number> {
  const [row] = await db
    .select({ max: sql<number>`coalesce(max(${savedOpportunities.position}), -1)` })
    .from(savedOpportunities)
    .where(and(eq(savedOpportunities.userId, userId), eq(savedOpportunities.status, status)));
  return Number(row?.max ?? -1) + 1;
}

/** Save to the user's tracking. Saving twice never duplicates (SPEC §E.4). */
export async function saveOpportunity(userId: string, opportunityId: string): Promise<{ savedId: string; already: boolean }> {
  const found = await getOpportunity(userId, opportunityId);
  if (!found) throw new OpportunityError("This opportunity is not available.");
  if (found.saved) return { savedId: found.saved.id, already: true };
  const checklist = (found.opp.requiredDocuments.length ? found.opp.requiredDocuments : DEFAULT_CHECKLIST).slice(0, 40).map((label) => ({ label, done: false }));
  const [row] = await db
    .insert(savedOpportunities)
    .values({ userId, opportunityId, checklist, position: await nextPosition(userId, "saved") })
    .onConflictDoNothing()
    .returning({ id: savedOpportunities.id });
  if (!row) {
    const [again] = await db
      .select({ id: savedOpportunities.id })
      .from(savedOpportunities)
      .where(and(eq(savedOpportunities.userId, userId), eq(savedOpportunities.opportunityId, opportunityId)));
    return { savedId: again.id, already: true };
  }
  await db.insert(applicationEvents).values({ savedId: row.id, kind: "saved", toValue: "saved" });
  return { savedId: row.id, already: false };
}

async function ownSaved(userId: string, savedId: string): Promise<SavedOpportunity> {
  const [row] = await db
    .select()
    .from(savedOpportunities)
    .where(and(eq(savedOpportunities.id, savedId), eq(savedOpportunities.userId, userId)))
    .limit(1);
  if (!row) throw new OpportunityError("This item is not in your applications.");
  return row;
}

export async function unsaveOpportunity(userId: string, savedId: string): Promise<void> {
  await ownSaved(userId, savedId);
  await db.delete(savedOpportunities).where(and(eq(savedOpportunities.id, savedId), eq(savedOpportunities.userId, userId)));
}

export type MoveExtras = { submittedAt?: string | null; interviewAt?: Date | null; interviewMode?: string | null; index?: number | null };

/**
 * Move a card (SPEC §F.8). Persists immediately; Applied records the submitted
 * date (default today); Interview records the date and creates a reminder on the
 * deadlines page. Every move is written to the item's history.
 */
export async function moveApplication(userId: string, savedId: string, status: ApplicationStatus, extras: MoveExtras = {}): Promise<SavedOpportunity> {
  const current = await ownSaved(userId, savedId);
  return db.transaction(async (tx) => {
    const patch: Partial<SavedOpportunity> = { status, updatedAt: new Date() };
    if (status === "applied" && !current.submittedAt) patch.submittedAt = extras.submittedAt || new Date().toISOString().slice(0, 10);
    if (status === "applied" && extras.submittedAt) patch.submittedAt = extras.submittedAt;
    if (status === "interview" && extras.interviewAt) {
      patch.interviewAt = extras.interviewAt;
      patch.interviewMode = extras.interviewMode || null;
    }
    if (current.archivedAt) patch.archivedAt = null;
    // Re-index the target column so the card lands where it was dropped.
    const column = await tx
      .select({ id: savedOpportunities.id, status: savedOpportunities.status })
      .from(savedOpportunities)
      .where(and(eq(savedOpportunities.userId, userId), ne(savedOpportunities.id, savedId), isNull(savedOpportunities.archivedAt)))
      .orderBy(asc(savedOpportunities.position), desc(savedOpportunities.updatedAt));
    const target = column.filter((c) => columnOf(c.status) === columnOf(status)).map((c) => c.id);
    const index = extras.index === null || extras.index === undefined ? target.length : Math.max(0, Math.min(extras.index, target.length));
    target.splice(index, 0, savedId);
    for (const [i, id] of target.entries()) {
      if (id === savedId) continue;
      await tx.update(savedOpportunities).set({ position: i }).where(eq(savedOpportunities.id, id));
    }
    patch.position = index;
    const [row] = await tx.update(savedOpportunities).set(patch).where(eq(savedOpportunities.id, savedId)).returning();
    if (current.status !== status) {
      await tx.insert(applicationEvents).values({ savedId, kind: "status", fromValue: current.status, toValue: status });
    }
    if (status === "interview" && extras.interviewAt) {
      const [opp] = await tx.select({ title: opportunities.title }).from(opportunities).where(eq(opportunities.id, current.opportunityId));
      await tx.insert(personalDeadlines).values({
        userId,
        kind: "interview",
        title: `Interview: ${opp?.title ?? "application"}`,
        dueAt: extras.interviewAt,
        opportunityId: current.opportunityId,
      });
      await tx.insert(applicationEvents).values({ savedId, kind: "interview", toValue: extras.interviewAt.toISOString() });
    }
    return row;
  });
}

export async function updateTracking(
  userId: string,
  savedId: string,
  patch: Partial<Pick<SavedOpportunity, "priority" | "personalDeadline" | "notes" | "applicationRef" | "submittedAt" | "decisionAt" | "outcome" | "checklist">>,
): Promise<void> {
  const current = await ownSaved(userId, savedId);
  await db.transaction(async (tx) => {
    await tx.update(savedOpportunities).set({ ...patch, updatedAt: new Date() }).where(eq(savedOpportunities.id, savedId));
    const events: (typeof applicationEvents.$inferInsert)[] = [];
    if (patch.priority && patch.priority !== current.priority) events.push({ savedId, kind: "priority", fromValue: current.priority, toValue: patch.priority });
    if (patch.checklist) {
      const done = patch.checklist.filter((c) => c.done).length;
      const before = current.checklist.filter((c) => c.done).length;
      if (done !== before) events.push({ savedId, kind: "checklist", fromValue: `${before}/${current.checklist.length}`, toValue: `${done}/${patch.checklist.length}` });
    }
    if (patch.decisionAt !== undefined && patch.decisionAt !== current.decisionAt && patch.decisionAt) events.push({ savedId, kind: "decision", toValue: patch.decisionAt });
    if (events.length) await tx.insert(applicationEvents).values(events);
  });
}

export async function bulkUpdate(
  userId: string,
  ids: string[],
  action: { kind: "status"; status: ApplicationStatus } | { kind: "priority"; priority: Priority } | { kind: "archive" } | { kind: "unarchive" } | { kind: "remove" },
): Promise<number> {
  const own = await db
    .select()
    .from(savedOpportunities)
    .where(and(eq(savedOpportunities.userId, userId), inArray(savedOpportunities.id, ids)));
  if (!own.length) return 0;
  const ownIds = own.map((r) => r.id);
  await db.transaction(async (tx) => {
    const scope = and(eq(savedOpportunities.userId, userId), inArray(savedOpportunities.id, ownIds));
    if (action.kind === "remove") {
      await tx.delete(savedOpportunities).where(scope);
      return;
    }
    const set: Partial<SavedOpportunity> =
      action.kind === "status"
        ? { status: action.status }
        : action.kind === "priority"
          ? { priority: action.priority }
          : { archivedAt: action.kind === "archive" ? new Date() : null };
    await tx.update(savedOpportunities).set({ ...set, updatedAt: new Date() }).where(scope);
    const events = own
      .map((r) => {
        if (action.kind === "status" && r.status !== action.status) return { savedId: r.id, kind: "status", fromValue: r.status, toValue: action.status };
        if (action.kind === "priority" && r.priority !== action.priority) return { savedId: r.id, kind: "priority", fromValue: r.priority, toValue: action.priority };
        if (action.kind === "archive" || action.kind === "unarchive") return { savedId: r.id, kind: action.kind };
        return null;
      })
      .filter((e): e is NonNullable<typeof e> => e !== null);
    if (events.length) await tx.insert(applicationEvents).values(events);
  });
  return ownIds.length;
}

/** The user's tracked items with what the board and list need. */
export async function listApplications(userId: string, options: { archived?: boolean; now?: Date } = {}) {
  const now = options.now ?? new Date();
  const rows = await db
    .select({
      saved: savedOpportunities,
      title: opportunities.title,
      type: opportunities.type,
      institution: opportunities.institution,
      provider: opportunities.provider,
      country: opportunities.country,
      officialUrl: opportunities.officialUrl,
      nextDeadline: nextDeadlineSql(now),
      openState: openStateSql(now),
    })
    .from(savedOpportunities)
    .innerJoin(opportunities, eq(opportunities.id, savedOpportunities.opportunityId))
    .where(and(eq(savedOpportunities.userId, userId), options.archived ? isNotNull(savedOpportunities.archivedAt) : isNull(savedOpportunities.archivedAt)))
    .orderBy(asc(savedOpportunities.position), desc(savedOpportunities.updatedAt));
  return rows.map((r) => ({ ...r, nextDeadline: r.nextDeadline ? new Date(r.nextDeadline) : null }));
}
export type ApplicationRow = Awaited<ReturnType<typeof listApplications>>[number];

export async function applicationEventsFor(userId: string, savedId: string) {
  await ownSaved(userId, savedId);
  return db.select().from(applicationEvents).where(eq(applicationEvents.savedId, savedId)).orderBy(desc(applicationEvents.createdAt)).limit(100);
}

export async function pipelineCounts(userId: string): Promise<Record<string, number>> {
  const rows = await db
    .select({ status: savedOpportunities.status, n: sql<number>`count(*)::int` })
    .from(savedOpportunities)
    .where(and(eq(savedOpportunities.userId, userId), isNull(savedOpportunities.archivedAt)))
    .groupBy(savedOpportunities.status);
  const out: Record<string, number> = {};
  for (const r of rows) out[columnOf(r.status)] = (out[columnOf(r.status)] ?? 0) + Number(r.n);
  return out;
}

// --- Dismissals ----------------------------------------------------------------------------------

export async function dismissKey(userId: string, key: string, reason: string | null): Promise<void> {
  await db
    .insert(opportunityDismissals)
    .values({ userId, dedupKey: key, reason })
    .onConflictDoUpdate({ target: [opportunityDismissals.userId, opportunityDismissals.dedupKey], set: { reason } });
}

export async function dismissedKeys(userId: string): Promise<Set<string>> {
  const rows = await db.select({ k: opportunityDismissals.dedupKey }).from(opportunityDismissals).where(eq(opportunityDismissals.userId, userId));
  return new Set(rows.map((r) => r.k));
}

/** Catalog matches for a set of keys (dedup during discovery). */
export async function findCatalogByKeys(dedupKeys: string[], urlKeys: string[]) {
  if (!dedupKeys.length && !urlKeys.length) return [];
  return db
    .select({ id: opportunities.id, dedupKey: opportunities.dedupKey, urlKey: opportunities.urlKey })
    .from(opportunities)
    .where(
      and(
        eq(opportunities.visibility, "catalog"),
        isNull(opportunities.mergedInto),
        or(dedupKeys.length ? inArray(opportunities.dedupKey, dedupKeys) : undefined, urlKeys.length ? inArray(opportunities.urlKey, urlKeys) : undefined),
      ),
    );
}

export const isClosedStatus = (s: ApplicationStatus) => (CLOSED_STATUSES as readonly string[]).includes(s);


/** The dedup keys of a form, for imports (SPEC §O.2). */
export function formKeys(form: OpportunityFormData) {
  return keysFor(formToData(form).data);
}
