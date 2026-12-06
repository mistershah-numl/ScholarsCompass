/**
 * Phase 5 exit checks (recorded fixtures): a moved professor is shown at the new
 * university; a guessed email is never stored; an already-contacted professor is
 * filtered out; repeat runs never duplicate; statuses move between tabs.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { outreach, professorEmails, professors } from "@/lib/db/schema";
import { hasTestDb, resetDatabase } from "@/tests/helpers/db";
import { registerUser } from "@/lib/auth/service";
import { saveProfile } from "@/lib/profile";
import { pageEmails } from "@/lib/net/html";
import type { Page } from "@/lib/net/page-reader";
import { createScholarLookup } from "@/lib/scholar";
import {
  ProfessorError,
  createPrivateProfessor,
  effectiveStatus,
  followUpDates,
  followUpsDue,
  getProfessor,
  outreachCounts,
  listProfessors,
  markSent,
  outreachForExport,
  saveProfessor,
  setOutreachStatus,
  suggestNoResponse,
  upsertCatalogProfessor,
  type ProfessorData,
} from "@/lib/professors";
import { professorFormSchema, professorPageSchema, professorQueriesSchema, sightingSchema, type ExtractedProfessor } from "@/lib/professors/schemas";
import { createProfessorRun, executeProfessorRun, saveProfResult, type ProfDiscoveryDeps, type ProfResult } from "@/lib/discovery/professors";
import { getRun } from "@/lib/research/runs";
import { adminListProfessors, createProfReport, listProfReports, mergeProfessors, openProfReportCount, profMergeCandidates, publishProfessor, resolveProfReport } from "@/lib/professors/admin";
import { listDeadlines } from "@/lib/deadlines";

const PASSWORD = "correct horse battery staple";
const NOW = new Date("2026-06-01T12:00:00Z");
const fixture = (name: string) => readFileSync(join(process.cwd(), "tests/fixtures/scholar", name), "utf8");

const PAGES: Record<string, { title: string; text: string }> = {
  // An old faculty page still online at the previous university.
  "https://www.concordia.ca/ginacody/computer-science/faculty/lena-moreau.html": {
    title: "Lena Moreau | Concordia University",
    text: "Dr. Lena Moreau\nAssistant Professor, Department of Computer Science and Software Engineering, Concordia University\nResearch areas: IoT security, intrusion detection, blockchain.\nEmail: lena.moreau@concordia.ca\nI am currently seeking graduate students in IoT security.",
  },
  // Her new official page.
  "https://cmps.ok.ubc.ca/about/contact/lena-moreau/": {
    title: "Lena Moreau - Computer Science - UBC Okanagan",
    text: "Dr. Lena Moreau joined UBC Okanagan in 2024 as an Associate Professor of Computer Science.\nShe was previously at Concordia University.\nResearch: IoT security and federated learning.\nEmail: Lena.Moreau@ubc.ca",
  },
  // A directory with no email for this professor: an address "found" by the model must be dropped.
  "https://www.etsmtl.ca/en/research/professors": {
    title: "Professors | ÉTS",
    text: "Our professors\nProf. Marc Tremblay, Professor, Department of Software Engineering, École de technologie supérieure.\nResearch: blockchain and smart-contract security, IoT security.\nAccepting MSc students for Fall 2027.\nGeneral inquiries: info@etsmtl.ca",
  },
  // Someone the user already wrote to.
  "https://www.uqac.ca/profs/sophie-gagnon": {
    title: "Sophie Gagnon | UQAC",
    text: "Sophie Gagnon, Professor, Department of Computer Science, Université du Québec à Chicoutimi.\nResearch: IoT security and edge computing.\nContact: sophie_gagnon@uqac.ca",
  },
};

const prof = (p: Partial<ExtractedProfessor> & { fullName: string; university: string }) => base(p);
function base(p: Partial<ExtractedProfessor> & { fullName: string; university: string }): ExtractedProfessor {
  return {
    title: "unknown",
    department: null,
    lab: null,
    labUrl: null,
    countryCode: "CA",
    city: null,
    researchAreas: [],
    summary: null,
    emails: [],
    phone: null,
    profileUrl: null,
    recruitingQuote: null,
    supervisionLanguages: [],
    instructionsQuote: null,
    doNotEmail: false,
    currentQuote: null,
    joinedYear: null,
    movedFrom: null,
    emeritus: false,
    evidence: [],
    ...p,
  };
}

const EXTRACT: Record<string, unknown> = {
  "https://www.concordia.ca/ginacody/computer-science/faculty/lena-moreau.html": {
    pageKind: "profile",
    leads: [],
    professors: [
      prof({
        fullName: "Lena Moreau",
        university: "Concordia University",
        title: "assistant",
        department: "Department of Computer Science and Software Engineering",
        researchAreas: ["IoT security", "intrusion detection", "blockchain"],
        emails: ["lena.moreau@concordia.ca"],
        recruitingQuote: "I am currently seeking graduate students in IoT security.",
        evidence: [{ field: "title", quote: "Assistant Professor, Department of Computer Science and Software Engineering, Concordia University" }],
      }),
    ],
  },
  "https://www.etsmtl.ca/en/research/professors": {
    pageKind: "directory",
    leads: [],
    professors: [
      prof({
        fullName: "Marc Tremblay",
        university: "École de technologie supérieure",
        title: "full",
        researchAreas: ["blockchain", "smart-contract security", "IoT security"],
        // Not on the page: built from the name pattern. Must never be stored.
        emails: ["marc.tremblay@etsmtl.ca"],
        recruitingQuote: "Accepting MSc students for Fall 2027.",
        evidence: [{ field: "title", quote: "Prof. Marc Tremblay, Professor, Department of Software Engineering" }],
      }),
    ],
  },
  "https://www.uqac.ca/profs/sophie-gagnon": {
    pageKind: "profile",
    leads: [],
    professors: [
      prof({ fullName: "Sophie Gagnon", university: "Université du Québec à Chicoutimi", title: "full", researchAreas: ["IoT security"], emails: ["sophie_gagnon@uqac.ca"] }),
    ],
  },
};

const SIGHTINGS: Record<string, unknown> = {
  "Lena Moreau|https://cmps.ok.ubc.ca/about/contact/lena-moreau/": {
    mentioned: true,
    currentHere: true,
    university: "University of British Columbia Okanagan",
    countryCode: "CA",
    currentQuote: "Dr. Lena Moreau joined UBC Okanagan in 2024 as an Associate Professor of Computer Science.",
    joinedYear: 2024,
    movedFrom: "Concordia University",
    movedQuote: "She was previously at Concordia University.",
    emails: ["Lena.Moreau@ubc.ca"],
    recruitingQuote: null,
    emeritus: false,
  },
};

function readPage(url: string): Promise<Page> {
  const p = PAGES[url];
  if (!p) return Promise.resolve({ ok: false, url, reason: "broken", status: 404, message: "The page returned 404." });
  return Promise.resolve({ ok: true, url, finalUrl: url, redirected: false, status: 200, title: p.title, text: p.text, links: [], emails: pageEmails(p.text, []) });
}

/** Recorded scholarly responses for Lena; the others are looked up in empty fixtures. */
function scholarFetch(): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = String(input);
    const body =
      /openalex\.org\/authors\?search=Lena/.test(url)
        ? fixture("openalex-authors-moreau.json")
        : /openalex\.org\/works\?filter=author\.id:A5000000001/.test(url)
          ? fixture("openalex-works-moreau.json")
          : /orcid\.org\/v3\.0\/0000-0002-1825-0097/.test(url)
            ? fixture("orcid-employments-moreau.json")
            : /openalex\.org\/authors\?search=Marc/.test(url)
              ? JSON.stringify({
                  results: [
                    {
                      id: "https://openalex.org/A5000000002",
                      display_name: "Marc Tremblay",
                      works_count: 40,
                      last_known_institutions: [{ display_name: "École de Technologie Supérieure", country_code: "CA" }],
                      affiliations: [{ institution: { display_name: "École de Technologie Supérieure", country_code: "CA" }, years: [2026, 2025, 2024] }],
                      topics: [],
                    },
                  ],
                })
              : /openalex\.org\/works\?filter=author\.id:A5000000002/.test(url)
                ? JSON.stringify({ results: [1, 2, 3, 4].map((i) => ({ id: `W${i}`, title: `Smart contract paper ${i}`, publication_year: 2025, authorships: [] })) })
                : JSON.stringify({ results: [], data: [] });
    return new Response(body, { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
}

function deps(): ProfDiscoveryDeps {
  return {
    now: () => NOW,
    readPage,
    embed: null,
    scholar: createScholarLookup({ fetchImpl: scholarFetch(), now: () => NOW }),
    search: async (query) => {
      if (query === '"Lena Moreau" professor')
        return [
          { title: "UBCO", url: "https://cmps.ok.ubc.ca/about/contact/lena-moreau/", snippet: "", provider: "tavily" as const },
          { title: "Concordia", url: "https://www.concordia.ca/ginacody/computer-science/faculty/lena-moreau.html", snippet: "", provider: "tavily" as const },
        ];
      if (query.startsWith('"')) return [];
      return [
        ...["https://www.concordia.ca/ginacody/computer-science/faculty/lena-moreau.html", "https://www.etsmtl.ca/en/research/professors", "https://www.uqac.ca/profs/sophie-gagnon"].map((url) => ({
          title: url,
          url,
          snippet: "",
          provider: "tavily" as const,
        })),
        { title: "Listing", url: "https://www.findaphd.com/supervisors/x", snippet: "", provider: "tavily" as const },
      ];
    },
    generateObject: (async (schema: unknown, input: { prompt?: string }) => {
      if (schema === professorQueriesSchema)
        return { object: { clusters: ["IoT intrusion detection", "smart-contract security"], queries: [{ query: "IoT security professor Canada graduate students", language: "en", kind: "topic" }, { query: "professeur sécurité IoT maîtrise recherche", language: "fr", kind: "topic" }] } };
      const url = /Page URL: (\S+)/.exec(input.prompt ?? "")![1];
      if (schema === professorPageSchema) return { object: EXTRACT[url] ?? { pageKind: "other", professors: [], leads: [] } };
      if (schema === sightingSchema) {
        const person = /Person: (.+)/.exec(input.prompt ?? "")![1];
        return { object: SIGHTINGS[`${person}|${url}`] ?? { mentioned: false, currentHere: false, university: null, countryCode: null, currentQuote: null, joinedYear: null, movedFrom: null, movedQuote: null, emails: [], recruitingQuote: null, emeritus: false } };
      }
      throw new Error("unexpected schema");
    }) as ProfDiscoveryDeps["generateObject"],
  };
}

const catalogData = (d: Partial<ProfessorData> & Pick<ProfessorData, "fullName" | "university" | "profileUrl">): ProfessorData => ({ sources: [], verificationStatus: "verified", ...d });

describe.skipIf(!hasTestDb)("phase 5: professors", () => {
  let userId: string;
  beforeEach(async () => {
    await resetDatabase();
    userId = (await registerUser({ email: "p@example.com", name: "Prof User", password: PASSWORD, consumeInvite: false })).id;
    await saveProfile(userId, { topics: ["IoT security", "Blockchain"], targetCountries: ["CA"], degreeTypes: ["research_masters"] });
  });

  it("moved professor shows the new university; guessed emails are never stored; contacted ones are filtered; repeat runs never duplicate", async () => {
    // The catalog already knows Lena at her old university, with her old (then verified) address.
    const old = await upsertCatalogProfessor(
      catalogData({ fullName: "Lena Moreau", university: "Concordia University", profileUrl: "https://www.concordia.ca/ginacody/computer-science/faculty/lena-moreau.html", country: "CA" }),
      [{ email: "lena.moreau@concordia.ca", state: "verified", sourceUrl: "https://www.concordia.ca/ginacody/computer-science/faculty/lena-moreau.html" }],
      [],
      { via: "discovery", actorId: null },
    );
    // The user already wrote to Sophie.
    const sophie = await upsertCatalogProfessor(
      catalogData({ fullName: "Sophie Gagnon", university: "Université du Québec à Chicoutimi", profileUrl: "https://www.uqac.ca/profs/sophie-gagnon" }),
      [{ email: "sophie_gagnon@uqac.ca", state: "verified", sourceUrl: "https://www.uqac.ca/profs/sophie-gagnon" }],
      [],
      { via: "discovery", actorId: null },
    );
    await markSent(userId, sophie.id, { to: "sophie_gagnon@uqac.ca", subject: "Prospective MSc student", body: "Dear Professor Gagnon, ...", sentAt: "2026-04-02T10:00:00Z", attachments: [] });

    const run1 = await createProfessorRun(userId, { mode: "quick", hint: "", filters: { countries: [], topics: [], recruitingOnly: false } });
    await executeProfessorRun(run1, deps());
    const r1 = (await getRun(userId, run1))!;
    expect(r1.status).toBe("done");
    const results = r1.results as ProfResult[];
    expect(results.map((r) => r.name).sort()).toEqual(["Lena Moreau", "Marc Tremblay"]);

    // Moved: shown at UBC Okanagan, "moved from Concordia", current email verified, old one outdated.
    const lena = results.find((r) => r.name === "Lena Moreau")!;
    expect(lena.university).toBe("University of British Columbia Okanagan");
    expect(lena.movedFrom).toBe("Concordia University");
    expect(lena.profileUrl).toBe("https://cmps.ok.ubc.ca/about/contact/lena-moreau/");
    expect(lena.emails).toEqual(expect.arrayContaining([expect.objectContaining({ email: "Lena.Moreau@ubc.ca", state: "verified" }), expect.objectContaining({ email: "lena.moreau@concordia.ca", state: "outdated" })]));
    expect(lena.recruiting).toBeNull(); // the recruiting quote was on the old page
    expect(lena.existingId).toBe(old.id);
    const [stored] = await db.select().from(professors).where(eq(professors.id, old.id));
    expect(stored.university).toBe("University of British Columbia Okanagan");
    expect(stored.movedFrom).toBe("Concordia University");
    expect(stored.affiliationHistory.map((h) => h.university)).toEqual(["Concordia University"]);
    const lenaEmails = await db.select().from(professorEmails).where(eq(professorEmails.professorId, old.id));
    expect(Object.fromEntries(lenaEmails.map((e) => [e.email, e.state]))).toEqual({ "lena.moreau@concordia.ca": "outdated", "Lena.Moreau@ubc.ca": "verified" });

    // Guessed email: never stored, not even in the run results.
    const marc = results.find((r) => r.name === "Marc Tremblay")!;
    expect(marc.emails).toEqual([]);
    expect(JSON.stringify(r1.results)).not.toContain("marc.tremblay@etsmtl.ca");
    expect(marc.recruiting?.quote).toBe("Accepting MSc students for Fall 2027.");
    expect(marc.activity).toBe("active");

    // Already contacted: filtered, with the date.
    const skipped = (r1.report as { skipped: { reason: string; name?: string; detail?: string }[] }).skipped;
    expect(skipped.find((s) => s.name === "Sophie Gagnon")).toMatchObject({ reason: "already_contacted", detail: "You contacted them on 2026-04-02." });
    expect(skipped.some((s) => s.reason === "aggregator")).toBe(true);

    // Save Marc: promoted into the catalog with no email at all.
    const savedMarc = await saveProfResult(userId, run1, results.indexOf(marc));
    expect(savedMarc.already).toBe(false);
    expect(await db.select().from(professorEmails).where(eq(professorEmails.professorId, savedMarc.professorId))).toEqual([]);

    // Repeat run: same people, no new rows.
    const before = (await db.select().from(professors)).length;
    const run2 = await createProfessorRun(userId, { mode: "quick", hint: "", filters: { countries: [], topics: [], recruitingOnly: false } });
    await executeProfessorRun(run2, deps());
    const results2 = (await getRun(userId, run2))!.results as ProfResult[];
    expect(results2.map((r) => r.existingId).sort()).toEqual([old.id, savedMarc.professorId].sort());
    expect((await db.select().from(professors)).length).toBe(before);
    const again = await saveProfResult(userId, run2, results2.findIndex((r) => r.name === "Marc Tremblay"));
    expect(again).toMatchObject({ professorId: savedMarc.professorId, outreachId: savedMarc.outreachId, already: true });
  }, 240_000);

  it("Mark Sent sets a 14-day follow-up; statuses move between tabs and persist", async () => {
    const p = await upsertCatalogProfessor(catalogData({ fullName: "Ada Byron", university: "Test University", profileUrl: "https://cs.test-university.edu/ada" }), [], [], { via: "admin", actorId: null });
    const { outreachId } = await saveProfessor(userId, p.id, { priority: "A" });
    expect((await listProfessors(userId, { tab: "to_contact" })).rows.map((r) => r.prof.id)).toEqual([p.id]);

    const sent = await markSent(userId, p.id, { to: "ada@test-university.edu", subject: "Hello", body: "Dear Professor Byron", sentAt: "2026-05-01T09:00:00Z", attachments: ["CV"] });
    expect(sent.followUpAt.toISOString()).toBe("2026-05-15T09:00:00.000Z");
    const [row] = await db.select().from(outreach).where(eq(outreach.id, outreachId));
    expect(row.status).toBe("contacted");
    expect(effectiveStatus(row.status, row.followUpAt, new Date("2026-05-10T00:00:00Z"))).toBe("contacted");
    expect(effectiveStatus(row.status, row.followUpAt, NOW)).toBe("follow_up_due");
    expect((await listProfessors(userId, { status: "follow_up_due" }, { now: NOW })).rows).toHaveLength(1);

    expect(await outreachCounts(userId, NOW)).toEqual({ to_contact: 0, contacted: 1, replied: 0, closed: 0, followUpDue: 1 });
    expect((await followUpsDue(userId, NOW)).map((f) => f.professorId)).toEqual([p.id]);
    await setOutreachStatus(userId, outreachId, "declined", "No openings this year");
    expect(await outreachCounts(userId, NOW)).toEqual({ to_contact: 0, contacted: 0, replied: 0, closed: 1, followUpDue: 0 });
    expect((await listProfessors(userId, { tab: "closed" })).rows.map((r) => r.prof.id)).toEqual([p.id]);
    expect((await listProfessors(userId, { tab: "contacted" })).rows).toHaveLength(0);
    const detail = await getProfessor(userId, p.id);
    expect(detail?.outreach?.status).toBe("declined");
    expect(detail?.events.map((e) => e.kind)).toEqual(expect.arrayContaining(["sent", "status"]));

    const day = 24 * 60 * 60 * 1000;
    const events = [0, 15, 30].map((d) => ({ kind: "sent", at: new Date(Date.parse("2026-01-01") + d * day) }));
    expect(suggestNoResponse("contacted", events, NOW)).toBe(true);
    expect(suggestNoResponse("contacted", [...events, { kind: "reply", at: new Date("2026-02-01") }], NOW)).toBe(false);
  }, 120_000);

  it("private professors and outreach are scoped to their owner", async () => {
    const other = (await registerUser({ email: "q@example.com", name: "Other", password: PASSWORD, consumeInvite: false })).id;
    const form = professorFormSchema.parse({ fullName: "Grace Hopper", university: "Test University", profileUrl: "https://cs.test-university.edu/grace", emails: ["grace@test-university.edu"] });
    const mine = await createPrivateProfessor(userId, form, async (url) => ({ ok: true, url, finalUrl: url, redirected: false, status: 200, title: "", text: "Grace Hopper grace@test-university.edu", emails: ["grace@test-university.edu"] }));
    expect((await createPrivateProfessor(userId, form, readPage)).existed).toBe(true);
    const detail = await getProfessor(userId, mine.id);
    expect(detail?.emails.map((e) => [e.email, e.state])).toEqual([["grace@test-university.edu", "verified"]]);
    expect(await getProfessor(other, mine.id)).toBeNull();
    await expect(saveProfessor(other, mine.id)).rejects.toBeInstanceOf(ProfessorError);
    const { outreachId } = await saveProfessor(userId, mine.id);
    await expect(setOutreachStatus(other, outreachId, "declined")).rejects.toBeInstanceOf(ProfessorError);
    expect((await listProfessors(other, {})).rows).toHaveLength(0);
  }, 60_000);

  it("admin merge moves outreach, keeps the kept record's timeline, and publishing a clash merges", async () => {
    const admin = (await registerUser({ email: "a@example.com", name: "Admin", password: PASSWORD, consumeInvite: false })).id;
    const keep = await upsertCatalogProfessor(catalogData({ fullName: "Ada Byron", university: "Test University", profileUrl: "https://cs.test-university.edu/ada" }), [], [], { via: "admin", actorId: null });
    const dup = await upsertCatalogProfessor(catalogData({ fullName: "Ada K. Byron", university: "Test University", profileUrl: "https://cs.test-university.edu/~abyron" }), [], [], { via: "admin", actorId: null });
    const other = (await registerUser({ email: "o@example.com", name: "O", password: PASSWORD, consumeInvite: false })).id;
    // userId tracks both records; `other` tracks only the duplicate.
    const a = await saveProfessor(userId, keep.id);
    await markSent(userId, dup.id, { to: "ada@test-university.edu", subject: "Hi", body: "Dear Professor Byron", sentAt: "2026-05-01T09:00:00Z", attachments: [] });
    await saveProfessor(other, dup.id);
    expect((await profMergeCandidates()).map((c) => [c.aId, c.bId].sort())).toEqual([[keep.id, dup.id].sort()]);
    expect((await adminListProfessors("all", "byron")).rows).toHaveLength(2);
    await createProfReport(other, dup.id, "problem", { reason: "duplicate", note: "same person" });
    expect(await openProfReportCount()).toBe(1);
    expect((await listProfReports("open")).map((x) => x.name)).toEqual(["Ada K. Byron"]);
    expect((await outreachForExport(userId, new Date("2026-05-02T00:00:00Z"))).map((x) => [x.name, x.status, x.sentCount])).toEqual([["Ada Byron", "to_contact", 0], ["Ada K. Byron", "contacted", 1]]);
    expect((await followUpDates(userId, new Date("2026-05-02T00:00:00Z"))).map((f) => f.professorId)).toEqual([dup.id]);
    expect((await listDeadlines(userId, { since: new Date("2026-05-02T00:00:00Z") })).map((d) => [d.kind, d.title])).toEqual([["follow_up", "Follow up with Ada K. Byron"]]);
    const r = await mergeProfessors(keep.id, dup.id, admin);
    const [report] = await listProfReports("open");
    expect(report.report.professorId).toBe(keep.id);
    await resolveProfReport(report.report.id, admin, "resolved");
    expect(await openProfReportCount()).toBe(0);
    expect(r.movedOutreach).toBe(1);
    const mine = await db.select().from(outreach).where(eq(outreach.userId, userId));
    expect(mine.map((o) => [o.id, o.professorId])).toEqual([[a.outreachId, keep.id]]);
    expect((await getProfessor(userId, keep.id))?.events.some((e) => e.kind === "sent")).toBe(true);
    expect((await getProfessor(other, keep.id))?.outreach).not.toBeNull();
    const [retired] = await db.select().from(professors).where(eq(professors.id, dup.id));
    expect(retired.mergedInto).toBe(keep.id);
    expect(await getProfessor(userId, dup.id)).toBeNull();

    // Adding someone already in the catalog by hand returns the catalog record.
    const same = professorFormSchema.parse({ fullName: "Ada Byron", university: "Test University", profileUrl: "https://cs.test-university.edu/people/ada" });
    expect(await createPrivateProfessor(other, same, readPage)).toEqual({ id: keep.id, existed: true });
    // A private entry made before the catalog had the person merges into it on publish.
    const grace = professorFormSchema.parse({ fullName: "Grace Hopper", university: "Test University", profileUrl: "https://cs.test-university.edu/grace" });
    const priv = await createPrivateProfessor(other, grace, readPage);
    const cat = await upsertCatalogProfessor(catalogData({ fullName: "Grace Hopper", university: "Test University", profileUrl: "https://cs.test-university.edu/~ghopper" }), [], [], { via: "admin", actorId: null });
    expect(cat.id).not.toBe(priv.id);
    await saveProfessor(other, priv.id);
    expect(await publishProfessor(priv.id, admin)).toEqual({ id: cat.id, merged: true });
    expect((await getProfessor(other, cat.id))?.outreach).not.toBeNull();
  }, 120_000);
});
