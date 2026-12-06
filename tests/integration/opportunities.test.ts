/**
 * Phase 4 exit checks: fixed-date open/closed filtering is correct in SQL and in
 * code; repeat discovery runs never create duplicates; ownership is enforced.
 */
import { and, eq, isNull } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { opportunities, opportunityDeadlines, savedOpportunities } from "@/lib/db/schema";
import { hasTestDb, resetDatabase } from "@/tests/helpers/db";
import { registerUser } from "@/lib/auth/service";
import { saveProfile } from "@/lib/profile";
import {
  OpportunityError,
  bulkUpdate,
  createPrivateOpportunity,
  getOpportunity,
  listApplications,
  listOpportunities,
  moveApplication,
  saveOpportunity,
  stateOf,
  upsertCatalogOpportunity,
  type OpportunityData,
} from "@/lib/opportunities";
import { mergeOpportunities, publishToCatalog } from "@/lib/opportunities/admin";
import { opportunityFormSchema, discoveryQueriesSchema, type ExtractedOpportunity } from "@/lib/opportunities/schemas";
import { RunError, createRun, executeRun, getRun, saveResult, type DiscoveryDeps, type StoredResult } from "@/lib/discovery/opportunities";
import { listDeadlines, markDeadline } from "@/lib/deadlines";
import type { Page } from "@/lib/net/page-reader";

const PASSWORD = "correct horse battery staple";
const NOW = new Date("2026-12-05T12:00:00Z");

const base = (title: string, extra: Partial<OpportunityData> = {}): OpportunityData => ({
  title,
  type: "scholarship",
  institution: "Test University",
  officialUrl: `https://test-university.example/${encodeURIComponent(title)}`,
  sources: [],
  ...extra,
});

describe.skipIf(!hasTestDb)("phase 4: opportunities", () => {
  let userId: string;
  beforeEach(async () => {
    await resetDatabase();
    userId = (await registerUser({ email: "o@example.com", name: "Opp User", password: PASSWORD, consumeInvite: false })).id;
  });

  it("fixed-date filtering: SQL open state matches the rules for past, near, future, upcoming, rolling and unknown", async () => {
    const at = (iso: string) => ({ label: null, dueAt: new Date(iso), sourceText: null });
    const cases: [string, Partial<OpportunityData>, ReturnType<typeof at>[], string][] = [
      ["Past deadline", {}, [at("2026-11-30T23:59:59Z")], "closed"],
      ["Closing in 10 days", {}, [at("2026-12-15T23:59:59Z")], "closing_soon"],
      ["Open until March", {}, [at("2027-03-01T23:59:59Z")], "open"],
      ["Past round plus future round", {}, [at("2026-10-01T00:00:00Z"), at("2027-02-01T00:00:00Z")], "open"],
      ["Opens in January", { opensAt: new Date("2027-01-10T00:00:00Z") }, [at("2027-04-01T00:00:00Z")], "upcoming"],
      ["Rolling admission", { rolling: true }, [], "open"],
      ["No dates", {}, [], "unknown"],
    ];
    for (const [title, extra, deadlines] of cases) await upsertCatalogOpportunity(base(title, extra), deadlines, { via: "admin", actorId: null });

    const { rows } = await listOpportunities(userId, {}, { now: NOW, limit: 50 });
    expect(rows).toHaveLength(cases.length);
    for (const [title, , , expected] of cases) {
      const row = rows.find((r) => r.opp.title === title)!;
      expect(row.openState, title).toBe(expected);
      const deadlines = await db.select().from(opportunityDeadlines).where(eq(opportunityDeadlines.opportunityId, row.opp.id));
      expect(stateOf(row.opp, deadlines, NOW), `${title} (code)`).toBe(expected);
    }

    const open = await listOpportunities(userId, { states: ["open", "closing_soon"] }, { now: NOW, limit: 50 });
    expect(open.rows.map((r) => r.opp.title).sort()).toEqual(["Closing in 10 days", "Open until March", "Past round plus future round", "Rolling admission"]);
    const closed = await listOpportunities(userId, { states: ["closed"] }, { now: NOW });
    expect(closed.rows.map((r) => r.opp.title)).toEqual(["Past deadline"]);

    // The same data a month later: "Closing in 10 days" is now closed.
    const later = await listOpportunities(userId, { states: ["closed"] }, { now: new Date("2027-01-05T12:00:00Z") });
    expect(later.rows.map((r) => r.opp.title).sort()).toEqual(["Closing in 10 days", "Past deadline"]);

    // Deadline range and nearest-deadline sort.
    const range = await listOpportunities(userId, { deadlineFrom: new Date("2027-01-01T00:00:00Z"), deadlineTo: new Date("2027-02-28T00:00:00Z") }, { now: NOW });
    expect(range.rows.map((r) => r.opp.title)).toEqual(["Past round plus future round"]);
    const sorted = await listOpportunities(userId, { states: ["open", "closing_soon"] }, { now: NOW, sort: "deadline" });
    expect(sorted.rows[0].opp.title).toBe("Closing in 10 days");
  });

  it("catalog upserts never duplicate by key or by official URL, and refresh dates", async () => {
    const a = await upsertCatalogOpportunity(base("MSc Computer Science"), [{ label: null, dueAt: new Date("2027-01-15T00:00:00Z"), sourceText: null }], { via: "discovery", actorId: null });
    const b = await upsertCatalogOpportunity(base("MSc  computer science!"), [{ label: null, dueAt: new Date("2027-02-15T00:00:00Z"), sourceText: null }], { via: "discovery", actorId: null });
    const c = await upsertCatalogOpportunity(base("Renamed title", { officialUrl: "https://www.test-university.example/MSc%20Computer%20Science/" }), [], { via: "discovery", actorId: null });
    expect(a.created).toBe(true);
    expect(b).toEqual({ id: a.id, created: false });
    expect(c.id).toBe(a.id);
    const rows = await db.select().from(opportunities);
    expect(rows).toHaveLength(1);
    const deadlines = await db.select().from(opportunityDeadlines).where(eq(opportunityDeadlines.opportunityId, a.id));
    expect(deadlines.map((d) => d.dueAt.toISOString())).toEqual(["2027-02-15T00:00:00.000Z"]);
  });

  it("repeat discovery runs never create duplicates; facts not on the page are dropped", async () => {
    await saveProfile(userId, { topics: ["IoT security"], targetCountries: ["CA"], degreeTypes: ["research_masters"], fundingRequirement: "full_only" });
    const pages: Record<string, string> = {
      "https://www.uqac.ca/bourses/iot": "Bourse de recherche en sécurité IoT. Fully funded MSc scholarship in IoT security. The application deadline is 15 January 2027. Stipend: CAD 25,000 per year.",
      "https://www.uqac.ca/bourses/iot-copy": "Bourse de recherche en sécurité IoT. Fully funded MSc scholarship in IoT security. The application deadline is 15 January 2027.",
      "https://cs.example.edu/old": "Old Fellowship in Networks. Applications closed on 1 March 2026.",
      "https://cs.example.edu/invented": "Some Program in Blockchain. Fully funded MSc scholarship in IoT security. Contact us for details.",
    };
    const extraction: Record<string, ExtractedOpportunity[]> = {
      "https://www.uqac.ca/bourses/iot": [scholarship("2027-01-15", "The application deadline is 15 January 2027.")],
      "https://www.uqac.ca/bourses/iot-copy": [scholarship("2027-01-15", "The application deadline is 15 January 2027.")],
      "https://cs.example.edu/old": [{ ...scholarship("2026-03-01", "Applications closed on 1 March 2026."), title: "Old Fellowship in Networks", institution: "Example U" }],
      // The model "found" a deadline that the page never states: it must be dropped.
      "https://cs.example.edu/invented": [{ ...scholarship("2027-05-01", "Apply by 1 May 2027."), title: "Some Program in Blockchain", institution: "Example U" }],
    };
    const deps: DiscoveryDeps = {
      now: () => NOW,
      search: async () => [
        ...Object.keys(pages).map((url) => ({ title: url, url, snippet: "", provider: "tavily" as const })),
        { title: "Listing", url: "https://www.findaphd.com/x", snippet: "", provider: "tavily" as const },
      ],
      readPage: async (url): Promise<Page> => ({ ok: true, url, finalUrl: url, redirected: false, status: 200, title: "", text: pages[url] }),
      generateObject: (async (schema: unknown, input: { prompt?: string }) => {
        if (schema === discoveryQueriesSchema) return { object: { queries: [{ query: "IoT security scholarship Canada", language: "en" }, { query: "bourse sécurité IoT maîtrise", language: "fr" }] } };
        const url = /Page URL: (\S+)/.exec(input.prompt ?? "")![1];
        return { object: { opportunities: extraction[url] } };
      }) as DiscoveryDeps["generateObject"],
    };

    const run1 = await createRun(userId, { mode: "quick", hint: "", filters: { countries: [], types: [], topics: [] } });
    await executeRun(run1, deps);
    const r1 = (await getRun(userId, run1))!;
    expect(r1.status).toBe("done");
    const results1 = r1.results as StoredResult[];
    expect(results1.map((r) => r.title)).toEqual(["Bourse de recherche en sécurité IoT"]);
    expect(results1[0].fit.grade).toBe("A");
    expect(results1[0].sources.some((s) => s.field === "deadline" && s.quote.includes("15 January 2027"))).toBe(true);
    const reasons = (r1.report as { skipped: { reason: string }[] }).skipped.map((s) => s.reason).sort();
    expect(reasons).toEqual(["aggregator", "closed", "duplicate", "no_dates"]);

    const saved1 = await saveResult(userId, run1, 0);
    expect(saved1.already).toBe(false);

    const run2 = await createRun(userId, { mode: "quick", hint: "", filters: { countries: [], types: [], topics: [] } });
    await executeRun(run2, deps);
    const results2 = (await getRun(userId, run2))!.results as StoredResult[];
    expect(results2).toHaveLength(1);
    expect(results2[0].existingId).toBe(saved1.opportunityId);
    const saved2 = await saveResult(userId, run2, 0);
    expect(saved2).toMatchObject({ opportunityId: saved1.opportunityId, savedId: saved1.savedId, already: true });

    expect(await db.select().from(opportunities).where(isNull(opportunities.mergedInto))).toHaveLength(1);
    expect(await db.select().from(savedOpportunities)).toHaveLength(1);
  }, 180_000);

  it("allows only one active run per user", async () => {
    await createRun(userId, { mode: "quick", hint: "", filters: { countries: [], types: [], topics: [] } });
    await expect(createRun(userId, { mode: "deep", hint: "", filters: { countries: [], types: [], topics: [] } })).rejects.toBeInstanceOf(RunError);
  });

  it("private items, tracking and deadlines are scoped to their owner", async () => {
    const other = (await registerUser({ email: "b@example.com", name: "B", password: PASSWORD, consumeInvite: false })).id;
    const form = opportunityFormSchema.parse({ title: "My private lead", type: "program", officialUrl: "https://lab.example.org/join", deadlines: [{ date: "2027-01-20" }] });
    const mine = await createPrivateOpportunity(userId, form);
    expect((await createPrivateOpportunity(userId, form)).existed).toBe(true);

    expect(await getOpportunity(other, mine.id)).toBeNull();
    expect((await listOpportunities(other, {}, { now: NOW })).rows).toHaveLength(0);
    await expect(saveOpportunity(other, mine.id)).rejects.toBeInstanceOf(OpportunityError);

    const { savedId } = await saveOpportunity(userId, mine.id);
    await expect(moveApplication(other, savedId, "applied")).rejects.toBeInstanceOf(OpportunityError);
    expect(await bulkUpdate(other, [savedId], { kind: "remove" })).toBe(0);
    await expect(markDeadline(other, `opportunity:${(await db.select().from(opportunityDeadlines))[0].id}`, { done: true })).rejects.toThrow();

    const moved = await moveApplication(userId, savedId, "applied");
    expect(moved.status).toBe("applied");
    expect(moved.submittedAt).toBe(new Date().toISOString().slice(0, 10));
    expect((await listApplications(userId)).map((a) => a.saved.status)).toEqual(["applied"]);
    expect((await listDeadlines(userId, { since: NOW })).map((d) => d.title)).toEqual(["My private lead"]);
    expect(await listDeadlines(other, { since: NOW })).toHaveLength(0);
  });

  it("merging keeps one record and moves every save without duplicating", async () => {
    const other = (await registerUser({ email: "c@example.com", name: "C", password: PASSWORD, consumeInvite: false })).id;
    const keep = await upsertCatalogOpportunity(base("PhD in AI Security"), [], { via: "admin", actorId: null });
    const dupe = await upsertCatalogOpportunity(base("PhD position in AI Security", { officialUrl: "https://test-university.example/phd-ai" }), [], { via: "admin", actorId: null });
    await saveOpportunity(userId, keep.id);
    await saveOpportunity(userId, dupe.id);
    await saveOpportunity(other, dupe.id);
    await mergeOpportunities(keep.id, dupe.id, userId);
    const saves = await db.select().from(savedOpportunities);
    expect(saves).toHaveLength(2);
    expect(saves.every((s) => s.opportunityId === keep.id)).toBe(true);
    expect((await listOpportunities(userId, {}, { now: NOW })).rows.map((r) => r.opp.id)).toEqual([keep.id]);

    // Publishing a private copy of a catalog record merges it instead of duplicating.
    const priv = await createPrivateOpportunity(other, opportunityFormSchema.parse({ title: "PhD in AI Security", type: "scholarship", officialUrl: "https://elsewhere.example/x", institution: "Test University" }));
    const published = await publishToCatalog(priv.id, userId);
    expect(published).toEqual({ id: keep.id, merged: true });
    expect(await db.select().from(opportunities).where(and(eq(opportunities.visibility, "catalog"), isNull(opportunities.mergedInto)))).toHaveLength(1);
  });
});

function scholarship(date: string, quote: string): ExtractedOpportunity {
  return {
    title: "Bourse de recherche en sécurité IoT",
    type: "scholarship",
    institution: "Université du Québec à Chicoutimi",
    department: null,
    lab: null,
    provider: null,
    countryCode: "CA",
    city: "Chicoutimi",
    timezone: "America/Toronto",
    summary: "Fully funded MSc scholarship in IoT security.",
    degreeLevels: ["master"],
    topics: ["IoT security"],
    languages: ["French"],
    thesisMode: "thesis",
    eligibilityScope: "unknown",
    eligibleCitizenships: [],
    minGpa: null,
    minGpaScale: null,
    languageRequirements: [],
    eligibilityNotes: null,
    fundingType: "full",
    stipendAmount: 25000,
    stipendCurrency: "CAD",
    stipendPeriod: "year",
    tuitionAmount: null,
    tuitionCurrency: null,
    tuitionPeriod: null,
    applicationFee: null,
    applicationFeeCurrency: null,
    feeWaiver: null,
    opensOn: null,
    rolling: false,
    deadlines: [{ label: null, date, time: null, quote }],
    startTerms: [],
    intakeYear: null,
    applicationRoute: "unknown",
    portalUrl: null,
    contactEmail: "invented@uqac.ca",
    requiredDocuments: [],
    instructions: null,
    evidence: [
      { field: "title", quote: "Bourse de recherche en sécurité IoT." },
      { field: "funding", quote: "Fully funded MSc scholarship in IoT security." },
      { field: "stipend", quote: "Stipend: CAD 25,000 per year." },
    ],
  };
}
