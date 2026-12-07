import "server-only";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { mailboxConnections, mailboxThreads, outreach, outreachEvents, professorEmails, professors, type SealedValue } from "@/lib/db/schema";
import { createPageReader, type ReadPage } from "@/lib/net/page-reader";
import {
  ProfessorError,
  followUpDays,
  getProfessor,
  saveProfessor,
  setOutreachStatus,
  visibleProf,
} from "@/lib/professors";
import { createProfReport } from "@/lib/professors/admin";
import { OUTREACH_STATUS_LABELS, type OutreachStatus, type PriorityGrade } from "@/lib/professors/constants";
import { namesMatch } from "@/lib/professors/normalize";
import { DEFAULT_SCAN_KEYWORDS, DEFAULT_SCAN_MONTHS, MAIL_PROVIDER_LABELS, type FollowUpLevel, type MailOutcome, type MailProvider, type MailScanSettings } from "./constants";
import { recommendFollowUp, statusForOutcome } from "./classify";
import { domainOf, lowerEmail, sameOrganisation } from "./parse";

/**
 * Mailbox import data layer (BP §6A.3). Every function is scoped to the owner.
 * Imported mail is used only for the owner's own tracking.
 */

export type Connection = typeof mailboxConnections.$inferSelect;
export type MailThread = typeof mailboxThreads.$inferSelect;

export class MailboxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MailboxError";
  }
}

const DAY = 24 * 60 * 60 * 1000;

export function defaultScanSettings(now = new Date()): MailScanSettings {
  const since = new Date(now);
  since.setUTCMonth(since.getUTCMonth() - DEFAULT_SCAN_MONTHS);
  return { keywords: [...DEFAULT_SCAN_KEYWORDS], since: since.toISOString().slice(0, 10), domains: [] };
}

// --- Connections -------------------------------------------------------------------------------------------

export async function listConnections(userId: string): Promise<Connection[]> {
  return db.select().from(mailboxConnections).where(eq(mailboxConnections.userId, userId)).orderBy(mailboxConnections.createdAt);
}

export async function getConnection(userId: string, id: string): Promise<Connection | null> {
  const [row] = await db
    .select()
    .from(mailboxConnections)
    .where(and(eq(mailboxConnections.id, id), eq(mailboxConnections.userId, userId)))
    .limit(1);
  return row ?? null;
}

/** Create or refresh a connection after the OAuth exchange. Reconnecting keeps settings and imported mail. */
export async function saveConnection(
  userId: string,
  input: { provider: MailProvider; accountEmail: string; tokens: SealedValue; scopes: string[]; adminVisible: boolean },
): Promise<{ id: string; created: boolean }> {
  const [existing] = await db
    .select({ id: mailboxConnections.id })
    .from(mailboxConnections)
    .where(and(eq(mailboxConnections.userId, userId), eq(mailboxConnections.provider, input.provider), sql`lower(${mailboxConnections.accountEmail}) = ${lowerEmail(input.accountEmail)}`))
    .limit(1);
  const now = new Date();
  if (existing) {
    await db
      .update(mailboxConnections)
      .set({ tokens: input.tokens, scopes: input.scopes, status: "active", lastError: null, disclosureAcceptedAt: now, adminVisibleAtConnect: input.adminVisible, updatedAt: now })
      .where(eq(mailboxConnections.id, existing.id));
    return { id: existing.id, created: false };
  }
  const count = (await listConnections(userId)).filter((c) => c.provider === input.provider).length;
  const [row] = await db
    .insert(mailboxConnections)
    .values({
      userId,
      provider: input.provider,
      label: count ? `${MAIL_PROVIDER_LABELS[input.provider]} (${input.accountEmail})` : input.provider === "gmail" ? "Gmail" : "Outlook",
      accountEmail: input.accountEmail,
      tokens: input.tokens,
      scopes: input.scopes,
      settings: defaultScanSettings(now),
      disclosureAcceptedAt: now,
      adminVisibleAtConnect: input.adminVisible,
    })
    .returning({ id: mailboxConnections.id });
  return { id: row.id, created: true };
}

export async function updateConnection(userId: string, id: string, input: { label: string; keywords: string[]; since: string; domains: string[] }): Promise<void> {
  const conn = await getConnection(userId, id);
  if (!conn) throw new MailboxError("This mailbox is not connected.");
  await db
    .update(mailboxConnections)
    .set({ label: input.label, settings: { keywords: input.keywords, since: input.since, domains: input.domains }, updatedAt: new Date() })
    .where(eq(mailboxConnections.id, id));
  await db.update(outreach).set({ mailboxSource: input.label }).where(and(eq(outreach.userId, userId), eq(outreach.mailboxSource, conn.label)));
}

/** Stop reading the mailbox: tokens are wiped. Imported mail stays until the user deletes it. */
export async function disconnect(userId: string, id: string, wiped: SealedValue): Promise<Connection> {
  const conn = await getConnection(userId, id);
  if (!conn) throw new MailboxError("This mailbox is not connected.");
  await db
    .update(mailboxConnections)
    .set({ status: "revoked", tokens: wiped, syncStatus: "idle", syncState: {}, lastError: null, updatedAt: new Date() })
    .where(eq(mailboxConnections.id, id));
  return conn;
}

/**
 * "Delete imported mail": the threads and every timeline entry the import created.
 * With `remove`, the connection itself goes too (only once it is disconnected).
 */
export async function deleteImported(userId: string, id: string, remove = false): Promise<{ threads: number }> {
  const conn = await getConnection(userId, id);
  if (!conn) throw new MailboxError("This mailbox is not connected.");
  if (remove && conn.status !== "revoked") throw new MailboxError("Disconnect the mailbox first.");
  return db.transaction(async (tx) => {
    const mine = tx.select({ id: outreach.id }).from(outreach).where(eq(outreach.userId, userId));
    await tx.delete(outreachEvents).where(and(inArray(outreachEvents.outreachId, mine), sql`${outreachEvents.payload}->>'connectionId' = ${id}`));
    const deleted = await tx.delete(mailboxThreads).where(and(eq(mailboxThreads.connectionId, id), eq(mailboxThreads.userId, userId))).returning({ id: mailboxThreads.id });
    await tx.update(outreach).set({ mailboxSource: null }).where(and(eq(outreach.userId, userId), eq(outreach.mailboxSource, conn.label)));
    if (remove) await tx.delete(mailboxConnections).where(eq(mailboxConnections.id, id));
    else await tx.update(mailboxConnections).set({ lastSyncedAt: null, syncProgress: {}, updatedAt: new Date() }).where(eq(mailboxConnections.id, id));
    return { threads: deleted.length };
  });
}

// --- Threads ---------------------------------------------------------------------------------------------------

export type ThreadFilters = { connectionId?: string; recommendation?: FollowUpLevel; outcome?: MailOutcome; pending?: boolean; professorId?: string; unmatched?: boolean };

export async function listThreads(userId: string, f: ThreadFilters = {}) {
  const where = [eq(mailboxThreads.userId, userId)];
  if (f.connectionId) where.push(eq(mailboxThreads.connectionId, f.connectionId));
  if (f.recommendation) where.push(eq(mailboxThreads.recommendation, f.recommendation));
  if (f.outcome) where.push(eq(mailboxThreads.outcome, f.outcome));
  if (f.pending) where.push(eq(mailboxThreads.suggestion, "pending"));
  if (f.professorId) where.push(eq(mailboxThreads.professorId, f.professorId));
  if (f.unmatched) where.push(isNull(mailboxThreads.professorId));
  return db
    .select({
      thread: mailboxThreads,
      label: mailboxConnections.label,
      provider: mailboxConnections.provider,
      professorName: professors.fullName,
      professorUniversity: professors.university,
      outreachStatus: outreach.status,
      priority: outreach.priority,
    })
    .from(mailboxThreads)
    .innerJoin(mailboxConnections, eq(mailboxConnections.id, mailboxThreads.connectionId))
    .leftJoin(professors, eq(professors.id, mailboxThreads.professorId))
    .leftJoin(outreach, eq(outreach.id, mailboxThreads.outreachId))
    .where(and(...where))
    .orderBy(desc(mailboxThreads.lastSentAt))
    .limit(2000);
}
export type ThreadRow = Awaited<ReturnType<typeof listThreads>>[number];

async function ownThread(userId: string, id: string): Promise<MailThread> {
  const [row] = await db
    .select()
    .from(mailboxThreads)
    .where(and(eq(mailboxThreads.id, id), eq(mailboxThreads.userId, userId)))
    .limit(1);
  if (!row) throw new MailboxError("This imported email is not available.");
  return row;
}

export async function pendingSuggestionCount(userId: string): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(mailboxThreads)
    .where(and(eq(mailboxThreads.userId, userId), eq(mailboxThreads.suggestion, "pending")));
  return Number(r?.n ?? 0);
}

const suggestionKey = (t: Pick<MailThread, "outcome" | "lastInboundAt">) => `${t.outcome}:${t.lastInboundAt?.toISOString() ?? ""}`;

/** Apply the suggested status (SPEC §G.4: the user confirms each suggestion). */
export async function acceptSuggestion(userId: string, threadId: string): Promise<{ status: OutreachStatus }> {
  const t = await ownThread(userId, threadId);
  if (t.suggestion !== "pending" || !t.suggestedStatus || !t.outreachId) throw new MailboxError("There is nothing to confirm here.");
  const status = t.suggestedStatus as OutreachStatus;
  const [conn] = await db.select({ label: mailboxConnections.label }).from(mailboxConnections).where(eq(mailboxConnections.id, t.connectionId));
  await setOutreachStatus(userId, t.outreachId, status, `From ${conn?.label ?? "your mailbox"}${t.outcomeQuote ? `: “${t.outcomeQuote}”` : ""}`);
  await db.update(mailboxThreads).set({ suggestion: "accepted", suggestionKey: suggestionKey(t), updatedAt: new Date() }).where(eq(mailboxThreads.id, t.id));
  if (status === "bounced" && t.professorId) await flagBouncedAddress(userId, t);
  return { status };
}

export async function dismissSuggestion(userId: string, threadId: string): Promise<void> {
  const t = await ownThread(userId, threadId);
  await db.update(mailboxThreads).set({ suggestion: "dismissed", suggestionKey: suggestionKey(t), updatedAt: new Date() }).where(eq(mailboxThreads.id, t.id));
}

/**
 * A confirmed bounce: an address the user added is marked outdated; a shared catalog
 * address is reported to the admins, who decide (it may be a temporary failure).
 */
async function flagBouncedAddress(userId: string, t: MailThread): Promise<void> {
  const [row] = await db
    .select()
    .from(professorEmails)
    .where(and(eq(professorEmails.professorId, t.professorId!), sql`lower(${professorEmails.email}) = ${lowerEmail(t.recipientEmail)}`))
    .limit(1);
  if (!row) return;
  if (row.addedBy === userId) {
    await db.update(professorEmails).set({ state: "outdated", checkedAt: new Date() }).where(eq(professorEmails.id, row.id));
    return;
  }
  if (!row.addedBy) {
    await createProfReport(userId, t.professorId!, "problem", { reason: "wrong_email", note: `Bounced on ${(t.lastInboundAt ?? new Date()).toISOString().slice(0, 10)}: ${t.recipientEmail}` }).catch(() => undefined);
  }
}

/**
 * After a bounce, read the professor's official page for the address it shows now.
 * Only an address literally on the page is proposed (never a guess).
 */
export async function findCorrectedEmail(userId: string, threadId: string, readPage: ReadPage = createPageReader()): Promise<{ email: string; sourceUrl: string } | null> {
  const t = await ownThread(userId, threadId);
  if (!t.professorId) throw new MailboxError("Link this email to a professor first.");
  const found = await getProfessor(userId, t.professorId);
  if (!found) throw new MailboxError("This professor is not available.");
  const page = await readPage(found.prof.profileUrl);
  if (!page.ok) throw new MailboxError(`Their page could not be read: ${page.message}`);
  const bounced = lowerEmail(t.recipientEmail);
  const options = (page.emails ?? []).filter((e) => lowerEmail(e) !== bounced);
  const pick = options.find((e) => sameOrganisation(domainOf(e), new URL(page.finalUrl).hostname)) ?? options.find((e) => sameOrganisation(domainOf(e), t.recipientDomain)) ?? null;
  const corrected = pick ? { email: pick, sourceUrl: page.finalUrl } : null;
  await db.update(mailboxThreads).set({ correctedEmail: corrected, updatedAt: new Date() }).where(eq(mailboxThreads.id, t.id));
  return corrected;
}

// --- Linking to professors and outreach -----------------------------------------------------------------------

/** The professor this recipient is: same email first, then same name at the same organisation. */
export async function matchProfessor(userId: string, t: Pick<MailThread, "recipientEmail" | "recipientName" | "recipientDomain">): Promise<{ id: string; by: "email" | "name" } | null> {
  const [byEmail] = await db
    .select({ id: professors.id })
    .from(professorEmails)
    .innerJoin(professors, eq(professors.id, professorEmails.professorId))
    .where(and(visibleProf(userId), sql`lower(${professorEmails.email}) = ${lowerEmail(t.recipientEmail)}`))
    .limit(1);
  if (byEmail) return { id: byEmail.id, by: "email" };
  if (!t.recipientName) return null;
  const candidates = await db
    .select({ id: professors.id, fullName: professors.fullName, profileUrl: professors.profileUrl, visibility: professors.visibility })
    .from(professors)
    .where(and(visibleProf(userId), sql`${professors.fullName} % ${t.recipientName}`))
    .limit(25);
  const hits = candidates.filter((c) => {
    if (!namesMatch(c.fullName, t.recipientName!)) return false;
    try {
      return sameOrganisation(new URL(c.profileUrl).hostname, t.recipientDomain);
    } catch {
      return false;
    }
  });
  // Prefer the user's own entry, then a catalog one; never guess between two different people.
  const own = hits.find((h) => h.visibility === "private");
  if (own) return { id: own.id, by: "name" };
  return hits.length === 1 ? { id: hits[0].id, by: "name" } : null;
}

/**
 * Bring one imported thread into outreach: save the professor if needed, add the sent
 * emails and replies to the timeline (once each), move an early status to Contacted
 * (a fact: the user did write), and leave reply outcomes as suggestions.
 */
export async function importThread(userId: string, threadId: string, now = new Date()): Promise<{ newSuggestion: boolean }> {
  const t = await ownThread(userId, threadId);
  const [conn] = await db.select().from(mailboxConnections).where(eq(mailboxConnections.id, t.connectionId));
  let outreachRow: typeof outreach.$inferSelect | null = null;
  if (t.professorId) {
    const { outreachId } = await saveProfessor(userId, t.professorId);
    [outreachRow] = await db.select().from(outreach).where(eq(outreach.id, outreachId));
  }
  if (outreachRow && conn) {
    const seen = new Set(
      (
        await db
          .select({ id: sql<string>`${outreachEvents.payload}->>'messageId'` })
          .from(outreachEvents)
          .where(and(eq(outreachEvents.outreachId, outreachRow.id), sql`${outreachEvents.payload} ? 'messageId'`))
      ).map((r) => r.id),
    );
    const lastReply = [...t.messages].reverse().find((m) => m.direction === "in" && m.kind === "reply");
    const events: (typeof outreachEvents.$inferInsert)[] = [];
    for (const m of t.messages) {
      if (seen.has(m.id)) continue;
      const base = { source: "mailbox", connectionId: conn.id, messageId: m.id };
      if (m.direction === "out") events.push({ outreachId: outreachRow.id, kind: "sent", at: new Date(m.at), payload: { ...base, to: m.to.join(", "), subject: m.subject, body: m.body, attachments: [] } });
      else if (m.kind === "reply")
        events.push({ outreachId: outreachRow.id, kind: "reply", at: new Date(m.at), payload: { ...base, summary: m.body.slice(0, 1500), outcome: m === lastReply && t.outcome !== "bounced" ? t.outcome : "replied" } });
      else if (m.kind === "bounce") events.push({ outreachId: outreachRow.id, kind: "bounce", at: new Date(m.at), payload: { ...base, summary: `Delivery to ${t.recipientEmail} failed.` } });
      else if (m.kind === "auto_reply") events.push({ outreachId: outreachRow.id, kind: "note", at: new Date(m.at), payload: { ...base, text: "Automatic reply (out of office or similar)." } });
      else if (m.kind === "not_opened") events.push({ outreachId: outreachRow.id, kind: "note", at: new Date(m.at), payload: { ...base, text: "Read receipt: deleted without being read." } });
    }
    if (events.length) await db.insert(outreachEvents).values(events);
    const patch: Partial<typeof outreach.$inferInsert> = { mailboxSource: conn.label, updatedAt: now };
    if (!outreachRow.lastContactedAt || outreachRow.lastContactedAt < t.lastSentAt) patch.lastContactedAt = t.lastSentAt;
    if (["to_contact", "drafting"].includes(outreachRow.status)) {
      patch.status = "contacted";
      patch.followUpAt = new Date(t.lastSentAt.getTime() + (await followUpDays(userId)) * DAY);
      await db.insert(outreachEvents).values({ outreachId: outreachRow.id, kind: "status", payload: { from: outreachRow.status, to: "contacted", note: `Found in ${conn.label}`, connectionId: conn.id } });
    }
    await db.update(outreach).set(patch).where(eq(outreach.id, outreachRow.id));
    outreachRow = { ...outreachRow, ...patch } as typeof outreachRow;
  }
  // Suggest a status only when it differs from the current one and was not already answered.
  const suggested = statusForOutcome(t.outcome);
  const key = suggestionKey(t);
  let suggestion = t.suggestion;
  if (outreachRow && suggested && suggested !== outreachRow.status && t.suggestionKey !== key) suggestion = "pending";
  else if (suggestion === "pending" && (!outreachRow || !suggested || suggested === outreachRow?.status)) suggestion = "none";
  const rec = recommendFollowUp({ outcome: t.outcome, sentCount: t.sentCount, lastSentAt: t.lastSentAt, lastInboundAt: t.lastInboundAt, fit: (outreachRow?.priority as PriorityGrade | null) ?? null }, now);
  await db
    .update(mailboxThreads)
    .set({ outreachId: outreachRow?.id ?? null, suggestedStatus: suggested, suggestion, recommendation: rec.level, recommendationReason: rec.reason, updatedAt: now })
    .where(eq(mailboxThreads.id, t.id));
  return { newSuggestion: suggestion === "pending" && t.suggestion !== "pending" };
}

/** Link an imported thread to a professor by hand (the user picks the record). */
export async function linkThread(userId: string, threadId: string, professorId: string): Promise<void> {
  await ownThread(userId, threadId);
  if (!(await getProfessor(userId, professorId))) throw new ProfessorError("This professor is not available.");
  await db.update(mailboxThreads).set({ professorId, matchedBy: "manual", updatedAt: new Date() }).where(eq(mailboxThreads.id, threadId));
  await importThread(userId, threadId);
}

export async function unlinkThread(userId: string, threadId: string): Promise<void> {
  const t = await ownThread(userId, threadId);
  await db.transaction(async (tx) => {
    if (t.outreachId) {
      const ids = t.messages.map((m) => m.id);
      if (ids.length)
        await tx.delete(outreachEvents).where(and(eq(outreachEvents.outreachId, t.outreachId), sql`${outreachEvents.payload}->>'connectionId' = ${t.connectionId}`, sql`${outreachEvents.payload}->>'messageId' in ${ids}`));
    }
    await tx
      .update(mailboxThreads)
      .set({ professorId: null, outreachId: null, matchedBy: null, suggestion: "none", suggestedStatus: null, updatedAt: new Date() })
      .where(eq(mailboxThreads.id, t.id));
  });
}

/** Professors the user can see, for the "Link to professor" picker. */
export async function searchProfessorsForLink(userId: string, q: string) {
  const like = `%${q.trim().replace(/[%_\\]/g, "\\$&")}%`;
  return db
    .select({ id: professors.id, fullName: professors.fullName, university: professors.university, visibility: professors.visibility })
    .from(professors)
    .where(and(visibleProf(userId), sql`(${professors.fullName} ilike ${like} or ${professors.university} ilike ${like})`))
    .orderBy(professors.fullName)
    .limit(12);
}

/** Prefill for "Add as professor" from an unmatched thread (only what the mail itself shows). */
export async function threadPrefill(userId: string, threadId: string) {
  const t = await ownThread(userId, threadId);
  return { name: t.recipientName ?? "", email: t.recipientEmail, university: t.university ?? "", country: t.country ?? "", field: t.field ?? "" };
}

// --- Admin -------------------------------------------------------------------------------------------------

/** Admins may read imported mail only when the owner allows it AND the user connected under that disclosure. */
export function adminCanViewMail(adminMailVisibility: boolean, conn: Pick<Connection, "adminVisibleAtConnect">): boolean {
  return adminMailVisibility && conn.adminVisibleAtConnect;
}

/** Connection metadata (no mail content) with thread counts, for the admin user page. */
export async function adminMailboxSummary(userId: string) {
  const conns = await listConnections(userId);
  const counts = await db
    .select({ connectionId: mailboxThreads.connectionId, n: sql<number>`count(*)::int` })
    .from(mailboxThreads)
    .where(eq(mailboxThreads.userId, userId))
    .groupBy(mailboxThreads.connectionId);
  return conns.map((c) => ({
    id: c.id,
    provider: c.provider,
    label: c.label,
    status: c.status,
    lastSyncedAt: c.lastSyncedAt,
    adminVisibleAtConnect: c.adminVisibleAtConnect,
    threads: Number(counts.find((x) => x.connectionId === c.id)?.n ?? 0),
  }));
}

// --- Used elsewhere ---------------------------------------------------------------------------------------------

/** Recipients of imported outreach, so discovery does not suggest people the user already wrote to. */
export async function mailboxContacts(userId: string) {
  return db
    .select({ email: mailboxThreads.recipientEmail, name: mailboxThreads.recipientName, domain: mailboxThreads.recipientDomain, at: mailboxThreads.firstSentAt })
    .from(mailboxThreads)
    .where(eq(mailboxThreads.userId, userId));
}

export function findMailboxContact(
  contacts: Awaited<ReturnType<typeof mailboxContacts>>,
  candidate: { name: string; emails: string[]; profileUrl: string },
): { at: Date } | null {
  const emails = new Set(candidate.emails.map(lowerEmail));
  let host = "";
  try {
    host = new URL(candidate.profileUrl).hostname;
  } catch {
    /* no host */
  }
  const hit = contacts.find((c) => emails.has(lowerEmail(c.email)) || (c.name && host && namesMatch(c.name, candidate.name) && sameOrganisation(c.domain, host)));
  return hit ? { at: hit.at } : null;
}

export function statusLabel(s: string | null): string {
  return s ? (OUTREACH_STATUS_LABELS[s as OutreachStatus] ?? s) : "—";
}
