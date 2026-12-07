import "server-only";
import ExcelJS from "exceljs";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { outreach, professors } from "@/lib/db/schema";
import { countryName } from "@/lib/profile/reference";
import { OUTREACH_STATUS_LABELS, type OutreachStatus } from "@/lib/professors/constants";
import { FOLLOW_UP_LEVEL_LABELS, MAIL_OUTCOME_LABELS } from "./constants";
import { listConnections, listThreads, mailboxContacts, findMailboxContact, type ThreadRow } from "./index";

/**
 * Mailbox export (BP §6A.3): Summary, one sheet per mailbox, and Suggested
 * Professors (saved but not yet contacted). Only the owner's rows.
 */

export const THREAD_COLUMNS = [
  "Professor",
  "University",
  "Country",
  "Email",
  "Field",
  "Subject",
  "Body",
  "First sent",
  "Follow-ups",
  "Response",
  "Status",
  "Follow-up?",
  "Next action",
] as const;

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");

/** Spreadsheet formula injection guard: text that starts like a formula is prefixed with '. */
export function safeCell(v: unknown): string | number {
  if (typeof v === "number") return v;
  let s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  // Excel caps a cell at 32,767 characters.
  return s.length > 32_000 ? `${s.slice(0, 32_000)}…` : s;
}

export function threadRow(r: ThreadRow): (string | number)[] {
  const t = r.thread;
  const response = t.outcome === "none" ? "No response" : `${MAIL_OUTCOME_LABELS[t.outcome]}${t.lastInboundAt ? ` (${day(t.lastInboundAt)})` : ""}${t.outcomeQuote ? `: "${t.outcomeQuote}"` : ""}`;
  return [
    r.professorName ?? t.recipientName ?? "",
    r.professorUniversity ?? t.university ?? "",
    t.country ? countryName(t.country) : "",
    t.recipientEmail,
    t.field ?? "",
    t.subject,
    t.body,
    day(t.firstSentAt),
    Math.max(0, t.sentCount - 1),
    response,
    r.outreachStatus ? (OUTREACH_STATUS_LABELS[r.outreachStatus as OutreachStatus] ?? r.outreachStatus) : "Not linked",
    FOLLOW_UP_LEVEL_LABELS[t.recommendation],
    t.recommendationReason,
  ].map(safeCell);
}

/** Saved professors not yet written to (and not found in any mailbox), best fit first. */
export async function suggestedProfessors(userId: string) {
  const [rows, contacts] = await Promise.all([
    db
      .select({
        name: professors.fullName,
        university: professors.university,
        country: professors.country,
        areas: professors.researchAreas,
        profileUrl: professors.profileUrl,
        recruiting: professors.recruiting,
        priority: outreach.priority,
        fitReason: outreach.fitReason,
        emails: sql<string[]>`coalesce((select array_agg(e.email) from professor_emails e where e.professor_id = ${professors.id}), '{}')`,
      })
      .from(outreach)
      .innerJoin(professors, eq(professors.id, outreach.professorId))
      .where(and(eq(outreach.userId, userId), inArray(outreach.status, ["to_contact", "drafting"]), sql`${outreach.lastContactedAt} is null`))
      .orderBy(sql`coalesce(${outreach.priority}, 'Z')`, asc(professors.fullName)),
    mailboxContacts(userId),
  ]);
  return rows.filter((r) => !findMailboxContact(contacts, { name: r.name, emails: r.emails, profileUrl: r.profileUrl }));
}

export async function buildMailboxExport(userId: string, connectionId?: string) {
  const connections = (await listConnections(userId)).filter((c) => !connectionId || c.id === connectionId);
  const threads = await listThreads(userId, { connectionId });
  const byConn = new Map(connections.map((c) => [c.id, threads.filter((t) => t.thread.connectionId === c.id)]));
  const suggested = await suggestedProfessors(userId);
  return { connections, threads, byConn, suggested };
}

const sheetName = (label: string, used: Set<string>) => {
  const base = label.replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 28) || "Mailbox";
  let name = base;
  for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base.slice(0, 26)} ${i}`;
  used.add(name.toLowerCase());
  return name;
};

export async function mailboxWorkbook(userId: string, connectionId?: string, now = new Date()): Promise<Buffer> {
  const data = await buildMailboxExport(userId, connectionId);
  const wb = new ExcelJS.Workbook();
  wb.creator = "Scholar Compass";
  wb.created = now;
  const used = new Set<string>();

  const summary = wb.addWorksheet(sheetName("Summary", used));
  summary.columns = [
    { header: "Mailbox", width: 32 },
    { header: "Account", width: 32 },
    { header: "Last sync", width: 14 },
    { header: "Professors contacted", width: 12 },
    { header: "Replied", width: 10 },
    { header: "Positive or meeting", width: 12 },
    { header: "On hold", width: 10 },
    { header: "Declined", width: 10 },
    { header: "Bounced", width: 10 },
    { header: "No response", width: 12 },
    { header: "Follow up: HIGH", width: 12 },
    { header: "Follow up: Maybe", width: 12 },
  ];
  for (const c of data.connections) {
    const rows = data.byConn.get(c.id) ?? [];
    const n = (f: (r: ThreadRow) => boolean) => rows.filter(f).length;
    summary.addRow([
      safeCell(c.label),
      safeCell(c.accountEmail),
      day(c.lastSyncedAt),
      rows.length,
      n((r) => r.thread.outcome !== "none" && r.thread.outcome !== "bounced" && r.thread.outcome !== "not_opened"),
      n((r) => r.thread.outcome === "positive" || r.thread.outcome === "meeting_offered"),
      n((r) => r.thread.outcome === "on_hold"),
      n((r) => r.thread.outcome === "declined"),
      n((r) => r.thread.outcome === "bounced"),
      n((r) => r.thread.outcome === "none" || r.thread.outcome === "not_opened"),
      n((r) => r.thread.recommendation === "high"),
      n((r) => r.thread.recommendation === "maybe"),
    ]);
  }
  summary.getRow(1).font = { bold: true };
  summary.views = [{ state: "frozen", ySplit: 1 }];

  for (const c of data.connections) {
    const ws = wb.addWorksheet(sheetName(c.label, used));
    ws.columns = THREAD_COLUMNS.map((h) => ({ header: h, width: h === "Body" ? 80 : h === "Subject" || h === "Next action" || h === "Response" ? 40 : 20 }));
    for (const r of data.byConn.get(c.id) ?? []) ws.addRow(threadRow(r));
    ws.getRow(1).font = { bold: true };
    ws.views = [{ state: "frozen", ySplit: 1 }];
    ws.getColumn(7).alignment = { wrapText: false, vertical: "top" };
  }

  const sp = wb.addWorksheet(sheetName("Suggested Professors", used));
  sp.columns = [
    { header: "Priority", width: 9 },
    { header: "Professor", width: 28 },
    { header: "University", width: 32 },
    { header: "Country", width: 16 },
    { header: "Research areas", width: 40 },
    { header: "Why a fit", width: 40 },
    { header: "Recruiting signal", width: 50 },
    { header: "Profile link", width: 50 },
  ];
  for (const r of data.suggested) {
    const row = sp.addRow(
      [r.priority ?? "", r.name, r.university, r.country ? countryName(r.country) : "", r.areas.join("; "), r.fitReason ?? "", r.recruiting ? `"${r.recruiting.quote}"` : "", r.profileUrl].map(safeCell),
    );
    if (/^https?:\/\//.test(r.profileUrl)) row.getCell(8).value = { text: r.profileUrl, hyperlink: r.profileUrl };
  }
  sp.getRow(1).font = { bold: true };
  sp.views = [{ state: "frozen", ySplit: 1 }];

  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** CSV: one file, all mailboxes, with a Mailbox column first. */
export async function mailboxCsv(userId: string, connectionId?: string): Promise<string> {
  const data = await buildMailboxExport(userId, connectionId);
  const q = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const lines = [["Mailbox", ...THREAD_COLUMNS].map(q).join(",")];
  for (const r of data.threads) lines.push([safeCell(r.label), ...threadRow(r)].map(q).join(","));
  return "﻿" + lines.join("\r\n");
}
