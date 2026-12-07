import "server-only";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { cvVersions, opportunities, outreach, professors, projects, savedOpportunities, users } from "@/lib/db/schema";
import { listDeadlines } from "@/lib/deadlines";
import { attachableDocuments } from "@/lib/documents";
import { linksOf } from "@/lib/links";
import { getOpportunity } from "@/lib/opportunities";
import { APPLICATION_STATUS_LABELS, FUNDING_TYPE_LABELS, OPPORTUNITY_TYPE_LABELS, type ApplicationStatus, type FundingType, type OpportunityType } from "@/lib/opportunities/constants";
import { getProfessor } from "@/lib/professors";
import { OUTREACH_STATUS_LABELS, PROFESSOR_TITLE_LABELS, type OutreachStatus } from "@/lib/professors/constants";
import { getProfile } from "@/lib/profile";
import { CURRENT_STATUS_LABELS, DEGREE_TYPE_LABELS, FUNDING_LABELS, type CurrentStatus, type DegreeType, type FundingRequirement } from "@/lib/profile/constants";
import { countryName } from "@/lib/profile/reference";

/**
 * What a chat knows (SPEC §H.2) and what Copy Context copies (SPEC §H.5): the
 * same sections, built from the user's own data and the entity's verified facts.
 * Never includes keys, other users' data or internal ids.
 */

export type ContextSection = { key: "profile" | "facts" | "status" | "linked" | "activity"; label: string; markdown: string };
export type EntityContext = { title: string; sections: ContextSection[] };

const day = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString().slice(0, 10) : null);
const line = (label: string, value: unknown) => {
  if (value === null || value === undefined || value === "" || (Array.isArray(value) && !value.length)) return null;
  return `- **${label}:** ${Array.isArray(value) ? value.join(", ") : String(value)}`;
};
const join = (lines: (string | null)[]) => lines.filter(Boolean).join("\n");

export async function profileSection(userId: string): Promise<ContextSection> {
  const [p, [u]] = await Promise.all([getProfile(userId), db.select({ name: users.name }).from(users).where(eq(users.id, userId)).limit(1)]);
  const markdown = join([
    line("Name", p.preferredName || u?.name),
    line("Current status", p.currentStatus ? (CURRENT_STATUS_LABELS[p.currentStatus as CurrentStatus] ?? p.currentStatus) : null),
    line("Citizenship", p.citizenships.map(countryName)),
    line("Lives in", p.residenceCountry ? countryName(p.residenceCountry) : null),
    ...p.education.map((e) => line("Education", [e.level, e.field, e.institution, e.gpa ? `GPA ${e.gpa}/${e.gpaScale}` : null, e.end ? `ends ${e.end}` : null].filter(Boolean).join(", "))),
    line("Tests", p.testScores.map((t) => `${t.test} ${t.overall}`)),
    line("Wants", p.degreeTypes.map((d) => DEGREE_TYPE_LABELS[d as DegreeType] ?? d)),
    line("Topics", p.topics),
    line("Research interests", p.researchInterests),
    line("Target countries", p.targetCountries.map(countryName)),
    line("Intakes", p.intakes),
    line("Funding", p.fundingRequirement ? (FUNDING_LABELS[p.fundingRequirement as FundingRequirement] ?? p.fundingRequirement) : null),
    line("Study languages", p.studyLanguages),
    line("Skills", p.skills.slice(0, 20).map((s) => s.name)),
    ...p.experiences.slice(0, 4).map((x) => line("Experience", `${x.title}, ${x.organisation} (${x.start}–${x.current ? "now" : x.end})`)),
    line("Publications", p.publications.slice(0, 6).map((x) => `${x.title} (${x.venue || x.status}${x.year ? `, ${x.year}` : ""})`)),
    line("Awards", p.awards.slice(0, 6).map((a) => `${a.name}${a.year ? ` (${a.year})` : ""}`)),
  ]);
  return { key: "profile", label: "My profile", markdown: markdown || "_The profile is empty._" };
}

export async function opportunityContext(userId: string, id: string): Promise<EntityContext | null> {
  const found = await getOpportunity(userId, id);
  if (!found) return null;
  const { opp: o, deadlines, saved } = found;
  const money = (a: string | number | null, c: string | null, per?: string | null) => (a ? `${a} ${c ?? ""}${per ? ` per ${per}` : ""}`.trim() : null);
  const facts = join([
    `### ${o.title}`,
    line("Type", OPPORTUNITY_TYPE_LABELS[o.type as OpportunityType] ?? o.type),
    line("Institution", [o.institution, o.department, o.lab].filter(Boolean).join(", ")),
    line("Where", [o.city, o.country ? countryName(o.country) : null].filter(Boolean).join(", ")),
    line("Degree levels", o.degreeLevels),
    line("Topics", o.topics),
    line("Funding", o.fundingType ? (FUNDING_TYPE_LABELS[o.fundingType as FundingType] ?? o.fundingType) : null),
    line("Stipend", money(o.stipendAmount, o.stipendCurrency, o.stipendPeriod)),
    line("Tuition", money(o.tuitionAmount, o.tuitionCurrency, o.tuitionPeriod)),
    line("Application fee", money(o.applicationFee, o.applicationFeeCurrency)),
    line("Eligibility", [o.eligibilityScope, o.eligibilityNotes].filter(Boolean).join(". ")),
    line("Minimum GPA", o.minGpa ? `${o.minGpa}${o.minGpaScale ? `/${o.minGpaScale}` : ""}` : null),
    line("Languages", o.languages),
    line("Opens", day(o.opensAt)),
    line("Rolling", o.rolling ? "yes" : null),
    ...deadlines.map((d) => line(`Deadline${d.label ? ` (${d.label})` : ""}`, `${d.dueAt.toISOString().slice(0, 16).replace("T", " ")} UTC${d.sourceText ? ` (page says "${d.sourceText}")` : ""}`)),
    line("Start", o.startTerms),
    line("Required documents", o.requiredDocuments),
    line("How to apply", o.instructions),
    line("Portal", o.portalUrl),
    line("Official page", o.officialUrl),
    o.description ? `\n${o.description.slice(0, 2500)}` : null,
    o.sources.length ? `\nSources:\n${o.sources.slice(-10).map((s) => `- ${s.field}: "${s.quote}" (${s.url})`).join("\n")}` : null,
  ]);
  const status = saved
    ? join([
        line("Status", APPLICATION_STATUS_LABELS[saved.status as ApplicationStatus] ?? saved.status),
        line("Priority", saved.priority),
        line("My deadline", saved.personalDeadline),
        line("Checklist", saved.checklist.map((c) => `${c.done ? "[x]" : "[ ]"} ${c.label}`)),
        line("Submitted", saved.submittedAt),
        line("Interview", day(saved.interviewAt)),
        saved.notes ? `\n**My notes:**\n${saved.notes.slice(0, 3000)}` : null,
      ])
    : "_Not saved yet._";
  return {
    title: o.title,
    sections: [await profileSection(userId), { key: "facts", label: "Opportunity facts", markdown: facts }, { key: "status", label: "My status and notes", markdown: status }],
  };
}

export async function professorContext(userId: string, id: string): Promise<EntityContext | null> {
  const found = await getProfessor(userId, id);
  if (!found) return null;
  const { prof: p, emails, works, outreach: o, events } = found;
  const facts = join([
    `### ${p.fullName}`,
    line("Title", PROFESSOR_TITLE_LABELS[p.title]),
    line("University", [p.university, p.department, p.lab].filter(Boolean).join(", ")),
    line("Where", [p.city, p.country ? countryName(p.country) : null].filter(Boolean).join(", ")),
    line("Research areas", p.researchAreas),
    line("Research summary", p.researchSummary),
    line("Recruiting", p.recruiting ? `"${p.recruiting.quote}" (${p.recruiting.url})` : null),
    line("Verified emails", emails.filter((e) => e.state === "verified").map((e) => e.email)),
    line("Application instructions", p.applicationInstructions),
    line("Asks not to be emailed", p.doNotEmail ? "yes" : null),
    line("Profile page", p.profileUrl),
    works.length ? `\nRecent work:\n${works.slice(0, 8).map((w) => `- ${w.title}${w.year ? ` (${w.year})` : ""}${w.venue ? `, ${w.venue}` : ""}${w.url ? ` ${w.url}` : ""}`).join("\n")}` : null,
  ]);
  const status = o
    ? join([
        line("Outreach status", OUTREACH_STATUS_LABELS[o.status as OutreachStatus] ?? o.status),
        line("Priority", o.priority),
        line("Fit", o.fitReason),
        line("Last contacted", day(o.lastContactedAt)),
        line("Follow up on", day(o.followUpAt)),
        line("Next action", o.nextAction),
        o.notes ? `\n**My notes:**\n${o.notes.slice(0, 3000)}` : null,
      ])
    : "_Not saved yet._";
  const activity = events
    .slice(0, 12)
    .map((e) => {
      const pl = e.payload as Record<string, unknown>;
      const d = day(e.at);
      if (e.kind === "sent") return `- ${d}: email sent, "${String(pl.subject ?? "")}"`;
      if (e.kind === "reply") return `- ${d}: reply (${String(pl.outcome ?? "replied")})${pl.summary ? `: ${String(pl.summary).slice(0, 300)}` : ""}`;
      if (e.kind === "bounce") return `- ${d}: bounced`;
      if (e.kind === "status") return pl.from ? `- ${d}: status → ${String(pl.to)}` : null;
      if (e.kind === "note") return `- ${d}: note: ${String(pl.text ?? "").slice(0, 300)}`;
      return null;
    })
    .filter(Boolean)
    .join("\n");
  const sections: ContextSection[] = [await profileSection(userId), { key: "facts", label: "Professor facts", markdown: facts }, { key: "status", label: "My outreach and notes", markdown: status }];
  if (activity) sections.push({ key: "activity", label: "Outreach timeline", markdown: activity });
  return { title: p.fullName, sections };
}

/** The Coach's view of the whole journey (SPEC §I): profile, saved items, outreach, deadlines. */
export async function coachContext(userId: string, now = new Date()): Promise<EntityContext> {
  const [profile, saved, outreachRows, deadlines, docs] = await Promise.all([
    profileSection(userId),
    db
      .select({ title: opportunities.title, institution: opportunities.institution, status: savedOpportunities.status, priority: savedOpportunities.priority, personalDeadline: savedOpportunities.personalDeadline })
      .from(savedOpportunities)
      .innerJoin(opportunities, eq(opportunities.id, savedOpportunities.opportunityId))
      .where(and(eq(savedOpportunities.userId, userId), isNull(savedOpportunities.archivedAt)))
      .limit(60),
    db
      .select({ name: professors.fullName, university: professors.university, status: outreach.status, priority: outreach.priority, followUpAt: outreach.followUpAt, lastContactedAt: outreach.lastContactedAt })
      .from(outreach)
      .innerJoin(professors, eq(professors.id, outreach.professorId))
      .where(and(eq(outreach.userId, userId), inArray(outreach.status, ["to_contact", "drafting", "contacted", "follow_up_due", "replied", "meeting_offered", "positive", "on_hold"])))
      .limit(80),
    listDeadlines(userId, { since: now }),
    attachableDocuments(userId),
  ]);
  const savedMd = saved.length
    ? saved.map((s) => `- ${s.title}${s.institution ? `, ${s.institution}` : ""}: ${APPLICATION_STATUS_LABELS[s.status as ApplicationStatus] ?? s.status}, priority ${s.priority}${s.personalDeadline ? `, my deadline ${s.personalDeadline}` : ""}`).join("\n")
    : "_No saved opportunities._";
  const outreachMd = outreachRows.length
    ? outreachRows.map((r) => `- ${r.name}, ${r.university}: ${OUTREACH_STATUS_LABELS[r.status as OutreachStatus] ?? r.status}${r.priority ? `, priority ${r.priority}` : ""}${r.lastContactedAt ? `, last contacted ${day(r.lastContactedAt)}` : ""}${r.followUpAt ? `, follow up ${day(r.followUpAt)}` : ""}`).join("\n")
    : "_No active outreach._";
  const soon = deadlines.filter((d) => !d.doneAt && d.dueAt.getTime() - now.getTime() < 60 * 86_400_000).slice(0, 25);
  const deadlinesMd = soon.length ? soon.map((d) => `- ${day(d.dueAt)}: ${d.title}${d.subtitle ? ` (${d.subtitle})` : ""}`).join("\n") : "_Nothing due in the next 60 days._";
  return {
    title: "Coach",
    sections: [
      profile,
      { key: "status", label: "Saved opportunities", markdown: savedMd },
      { key: "activity", label: "Outreach", markdown: outreachMd },
      { key: "linked", label: "Deadlines in the next 60 days", markdown: deadlinesMd },
      { key: "facts", label: "My documents", markdown: docs.length ? docs.slice(0, 40).map((d) => `- ${d.name} (${d.category}, id ${d.id})`).join("\n") : "_No documents with text._" },
    ],
  };
}

export function contextMarkdown(ctx: EntityContext, keys?: ContextSection["key"][]): string {
  return [`# ${ctx.title}`, ...ctx.sections.filter((s) => !keys || keys.includes(s.key)).map((s) => `## ${s.label}\n${s.markdown}`)].join("\n\n");
}

/** A project chat (SPEC §K.1): the project and what it links to. */
export async function projectContext(userId: string, id: string): Promise<EntityContext | null> {
  const [p] = await db.select().from(projects).where(and(eq(projects.userId, userId), eq(projects.id, id))).limit(1);
  if (!p) return null;
  const links = await linksOf(userId, "project", id);
  const facts = join([
    `### ${p.title}`,
    line("Role", p.role),
    line("Organisation or course", p.organisation),
    line("Dates", [p.startDate, p.ongoing ? "present" : p.endDate].filter(Boolean).join(" – ")),
    line("Summary", p.summary),
    line("Tech", p.techTags),
    line("Topics", p.topicTags),
    line("Metrics", p.metrics),
    line("Team size", p.teamSize),
    line("Links", p.links.map((l) => `${l.label}: ${l.url}`)),
    line("Publications", p.publications),
    line("CV bullets", p.bullets),
    p.details ? `\n${p.details.slice(0, 6000)}` : null,
  ]);
  const sections: ContextSection[] = [await profileSection(userId), { key: "facts", label: "Project", markdown: facts }];
  if (links.length) sections.push({ key: "linked", label: "Linked items", markdown: links.map((l) => `- ${l.type}: ${l.title}`).join("\n") });
  return { title: p.title, sections };
}

/** The application workspace chat (SPEC §L.1): the target, linked projects and CV versions for it. */
export async function applicationContext(userId: string, targetType: "opportunity" | "professor", id: string): Promise<EntityContext | null> {
  const base = targetType === "opportunity" ? await opportunityContext(userId, id) : await professorContext(userId, id);
  if (!base) return null;
  const links = await linksOf(userId, targetType, id);
  const versions = await db
    .select({ number: cvVersions.number, name: cvVersions.name, status: cvVersions.compileStatus, pages: cvVersions.pages })
    .from(cvVersions)
    .where(and(eq(cvVersions.userId, userId), eq(cvVersions.targetType, targetType), eq(cvVersions.targetId, id)))
    .limit(10);
  const linked = [
    ...links.map((l) => `- ${l.type}${l.type === "project" && l.highlight ? " (highlight)" : ""}: ${l.title}`),
    ...versions.map((v) => `- CV version v${v.number} "${v.name}" (${v.status}${v.pages ? `, ${v.pages} pages` : ""})`),
  ].join("\n");
  return { title: `Application: ${base.title}`, sections: [...base.sections, { key: "linked", label: "Linked projects and CVs", markdown: linked || "_Nothing linked yet._" }] };
}
