/**
 * Phase 5b exit checks: a recorded mailbox (fictional Gmail API responses) gives
 * the right statuses, bounces and follow-up advice, links to the catalog, asks the
 * user to confirm each status, never duplicates on re-sync, and exports a valid .xlsx.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import ExcelJS from "exceljs";
import { and, eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { registerUser } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { mailboxThreads, notifications, outreach, outreachEvents, professorEmails, professorReports } from "@/lib/db/schema";
import {
  acceptSuggestion,
  deleteImported,
  dismissSuggestion,
  findCorrectedEmail,
  findMailboxContact,
  listThreads,
  mailboxContacts,
  pendingSuggestionCount,
  saveConnection,
} from "@/lib/mailbox";
import { mailboxCsv, mailboxWorkbook } from "@/lib/mailbox/export";
import { wipedTokens } from "@/lib/mailbox/oauth";
import { createGmailApi, type GmailMessage } from "@/lib/mailbox/providers";
import { driveSyncInline, requestSync } from "@/lib/mailbox/sync";
import type { Page } from "@/lib/net/page-reader";
import { saveProfessor, upsertCatalogProfessor, type ProfessorData } from "@/lib/professors";
import { hasTestDb, resetDatabase } from "@/tests/helpers/db";

const PASSWORD = "correct horse battery staple";
const NOW = new Date("2026-06-01T12:00:00Z");
const gmail = JSON.parse(readFileSync(join(process.cwd(), "tests/fixtures/mailbox/gmail.json"), "utf8")) as {
  account: string;
  pages: { messages: { id: string; threadId: string }[]; nextPageToken?: string }[];
  threads: Record<string, { messages: GmailMessage[] }>;
};

function fakeGmail() {
  const impl = (async (input: string | URL) => {
    const url = new URL(String(input));
    const body = url.pathname.endsWith("/messages")
      ? gmail.pages[url.searchParams.get("pageToken") === "page-2" ? 1 : 0]
      : gmail.threads[decodeURIComponent(url.pathname.split("/").pop()!)];
    return new Response(JSON.stringify(body), { status: body ? 200 : 404, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return createGmailApi(async () => "token", gmail.account, impl);
}

const catalog = (d: Pick<ProfessorData, "fullName" | "university" | "profileUrl"> & Partial<ProfessorData>): ProfessorData => ({ sources: [], verificationStatus: "verified", ...d });

describe.skipIf(!hasTestDb)("phase 5b: mailbox import", () => {
  let userId: string;
  let connectionId: string;
  let doeId: string;
  let tremblayId: string;
  let leeId: string;

  beforeEach(async () => {
    await resetDatabase();
    userId = (await registerUser({ email: "alex@example.com", name: "Alex", password: PASSWORD, consumeInvite: false })).id;
    doeId = (
      await upsertCatalogProfessor(
        catalog({ fullName: "Jane Doe", university: "Northfield University", profileUrl: "https://cs.northfield.edu/people/jane-doe", country: "US" }),
        [{ email: "jane.doe@cs.northfield.edu", state: "verified", sourceUrl: "https://cs.northfield.edu/people/jane-doe" }],
        [],
        { via: "admin", actorId: null },
      )
    ).id;
    tremblayId = (
      await upsertCatalogProfessor(
        catalog({ fullName: "Marc Tremblay", university: "University of Riverton", profileUrl: "https://www.riverton.ac.uk/staff/marc-tremblay", country: "GB" }),
        [{ email: "m.tremblay@riverton.ac.uk", state: "verified", sourceUrl: "https://www.riverton.ac.uk/staff/marc-tremblay" }],
        [],
        { via: "admin", actorId: null },
      )
    ).id;
    // No email on record: matched by name at the same organisation.
    leeId = (await upsertCatalogProfessor(catalog({ fullName: "Sam Lee", university: "Hollow University", profileUrl: "https://www.uni-hollow.de/team/sam-lee", country: "DE" }), [], [], { via: "admin", actorId: null })).id;
    // Already saved with a priority, before the import.
    await saveProfessor(userId, doeId, { priority: "A" });

    connectionId = (await saveConnection(userId, { provider: "gmail", accountEmail: gmail.account, tokens: wipedTokens(userId), scopes: ["gmail.readonly"], adminVisible: false })).id;
    await db.execute(sql`update mailbox_connections set settings = jsonb_set(settings, '{since}', '"2025-06-01"') where id = ${connectionId}`);
  });

  const sync = async () => {
    expect(await requestSync(userId, connectionId)).toBe(true);
    await driveSyncInline(connectionId, { api: fakeGmail(), classify: null, now: () => NOW });
  };

  it("imports outreach with correct statuses, bounces, follow-up advice and links", async () => {
    await sync();
    const rows = await listThreads(userId);
    const by = (email: string) => rows.find((r) => r.thread.recipientEmail === email)!;
    expect(rows).toHaveLength(5);
    expect(rows.some((r) => r.thread.recipientEmail.includes("gmail.com"))).toBe(false);

    const doe = by("jane.doe@cs.northfield.edu");
    expect(doe.thread.outcome).toBe("meeting_offered");
    expect(doe.thread.matchedBy).toBe("email");
    expect(doe.thread.professorId).toBe(doeId);
    expect(doe.thread.suggestion).toBe("pending");
    expect(doe.thread.suggestedStatus).toBe("meeting_offered");
    expect(doe.thread.recommendation).toBe("high"); // positive, no news since March
    expect(doe.outreachStatus).toBe("contacted"); // a fact; the reply outcome waits for confirmation
    expect(doe.thread.body).not.toContain("+1 555 0100");

    const tremblay = by("m.tremblay@riverton.ac.uk");
    expect(tremblay.thread.outcome).toBe("bounced");
    expect(tremblay.thread.recommendation).toBe("no");
    expect(tremblay.thread.suggestedStatus).toBe("bounced");

    const lee = by("sam.lee@uni-hollow.de");
    expect(lee.thread.recipientName).toBe("Sam Lee");
    expect(lee.thread.matchedBy).toBe("name");
    expect(lee.thread.professorId).toBe(leeId);
    expect(lee.thread.outcome).toBe("declined");
    expect(lee.thread.university).toBe("Hollow University");
    expect(lee.thread.country).toBe("DE");

    const osei = by("k.osei@northfield.edu");
    expect(osei.thread.professorId).toBeNull();
    expect(osei.thread.sentCount).toBe(2);
    expect(osei.thread.recommendation).toBe("maybe");
    expect(osei.thread.university).toBe("Northfield University"); // from a catalog record at the same organisation

    const ivanova = by("r.ivanova@northfield.edu");
    expect(ivanova.thread.outcome).toBe("none");
    expect(ivanova.thread.recommendation).toBe("wait");

    // Timeline: each sent email once, with the reply.
    const [doeOutreach] = await db.select().from(outreach).where(and(eq(outreach.userId, userId), eq(outreach.professorId, doeId)));
    expect(doeOutreach.mailboxSource).toBe("Gmail");
    expect(doeOutreach.priority).toBe("A");
    const kinds = (await db.select({ kind: outreachEvents.kind }).from(outreachEvents).where(eq(outreachEvents.outreachId, doeOutreach.id))).map((e) => e.kind).sort();
    expect(kinds).toEqual(["reply", "sent", "status", "status"]);

    // One notification for the three suggestions.
    expect(await pendingSuggestionCount(userId)).toBe(3);
    const notes = await db.select().from(notifications).where(eq(notifications.userId, userId));
    expect(notes.map((n) => n.title)).toEqual(["3 replies detected; review suggested statuses"]);

    // Re-sync: nothing duplicates, no new notification.
    await sync();
    expect(await listThreads(userId)).toHaveLength(5);
    const events = await db.select({ n: sql<number>`count(*)::int` }).from(outreachEvents).where(eq(outreachEvents.outreachId, doeOutreach.id));
    expect(events[0].n).toBe(4);
    expect(await db.select().from(notifications).where(eq(notifications.userId, userId))).toHaveLength(1);

    // Discovery skips people already written to.
    const contacts = await mailboxContacts(userId);
    expect(findMailboxContact(contacts, { name: "Kwame Osei", emails: [], profileUrl: "https://www.northfield.edu/~osei" })).not.toBeNull();
    expect(findMailboxContact(contacts, { name: "Kwame Osei", emails: [], profileUrl: "https://www.other-university.edu/~osei" })).toBeNull();
    expect(findMailboxContact(contacts, { name: "Someone", emails: ["K.Osei@northfield.edu"], profileUrl: "https://x.example" })).not.toBeNull();
    expect(findMailboxContact(contacts, { name: "Sam Lee", emails: [], profileUrl: "https://www.uni-hollow.de/team/sam-lee" })).not.toBeNull();
  });

  it("asks before changing a status, and handles a confirmed bounce", async () => {
    await sync();
    const rows = await listThreads(userId);
    const doe = rows.find((r) => r.thread.professorId === doeId)!;
    const tremblay = rows.find((r) => r.thread.professorId === tremblayId)!;
    const lee = rows.find((r) => r.thread.professorId === leeId)!;

    await acceptSuggestion(userId, doe.thread.id);
    const [o] = await db.select().from(outreach).where(eq(outreach.id, doe.thread.outreachId!));
    expect(o.status).toBe("meeting_offered");
    await dismissSuggestion(userId, lee.thread.id);
    expect((await db.select().from(outreach).where(eq(outreach.id, lee.thread.outreachId!)))[0].status).toBe("contacted");

    // A bounce on a catalog address is reported to admins, never changed silently.
    await acceptSuggestion(userId, tremblay.thread.id);
    const reports = await db.select().from(professorReports).where(eq(professorReports.professorId, tremblayId));
    expect(reports).toHaveLength(1);
    expect(reports[0].reason).toBe("wrong_email");
    expect((await db.select().from(professorEmails).where(eq(professorEmails.professorId, tremblayId)))[0].state).toBe("verified");

    // The corrected address comes only from the official page.
    const page: Page = {
      ok: true,
      url: "https://www.riverton.ac.uk/staff/marc-tremblay",
      finalUrl: "https://www.riverton.ac.uk/staff/marc-tremblay",
      redirected: false,
      status: 200,
      title: "Marc Tremblay",
      text: "Contact: marc.tremblay@riverton.ac.uk",
      emails: ["m.tremblay@riverton.ac.uk", "marc.tremblay@riverton.ac.uk", "office@other.example"],
    } as Page;
    expect(await findCorrectedEmail(userId, tremblay.thread.id, async () => page)).toEqual({ email: "marc.tremblay@riverton.ac.uk", sourceUrl: page.ok ? page.finalUrl : "" });

    // Accepted and dismissed suggestions are not asked again on the next sync.
    await sync();
    expect(await pendingSuggestionCount(userId)).toBe(0);
  });

  it("exports a valid .xlsx and a CSV, and deletes imported mail in one click", async () => {
    await sync();
    const buf = await mailboxWorkbook(userId, undefined, NOW);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Summary", "Gmail", "Suggested Professors"]);
    const sheet = wb.getWorksheet("Gmail")!;
    expect((sheet.getRow(1).values as unknown[]).slice(1)).toEqual([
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
    ]);
    expect(sheet.rowCount).toBe(6);
    const summary = wb.getWorksheet("Summary")!;
    expect(summary.getRow(2).getCell(4).value).toBe(5);
    expect(summary.getRow(2).getCell(9).value).toBe(1); // bounced
    // Saved but never written to: suggested; written-to professors are not.
    const anon = await upsertCatalogProfessor(catalog({ fullName: "Ines Duarte", university: "Northfield University", profileUrl: "https://cs.northfield.edu/people/ines-duarte" }), [], [], { via: "admin", actorId: null });
    await saveProfessor(userId, anon.id, { priority: "B" });
    const wb2 = new ExcelJS.Workbook();
    await wb2.xlsx.load((await mailboxWorkbook(userId, undefined, NOW)) as unknown as ArrayBuffer);
    const suggested = wb2.getWorksheet("Suggested Professors")!;
    expect(suggested.rowCount).toBe(2);
    expect(suggested.getRow(2).getCell(2).value).toBe("Ines Duarte");

    const csv = await mailboxCsv(userId);
    expect(csv.split("\r\n")[0]).toContain('"Mailbox","Professor","University"');
    expect(csv.split("\r\n")).toHaveLength(6);

    const r = await deleteImported(userId, connectionId);
    expect(r.threads).toBe(5);
    expect(await db.select().from(mailboxThreads).where(eq(mailboxThreads.userId, userId))).toHaveLength(0);
    const left = await db.select({ n: sql<number>`count(*)::int` }).from(outreachEvents).where(sql`${outreachEvents.payload}->>'connectionId' = ${connectionId}`);
    expect(left[0].n).toBe(0);
  });
});
