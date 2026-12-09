import "server-only";
import { and, eq, ilike, isNull, or, sql, type SQL } from "drizzle-orm";
import type { AuthContext } from "@/lib/auth/guards";
import { db } from "@/lib/db";
import { cvVersions, cvs, documents, emailDrafts, opportunities, outreach, professors, projects, savedOpportunities, statements, users } from "@/lib/db/schema";

/**
 * Global search (SPEC §O.1): the user's own saved items, projects, documents (name
 * and text), CV versions, drafts, statements and notes; for admins also users and
 * catalog items. Substring matches plus pg_trgm similarity for typos.
 */

export type SearchHit = { group: string; title: string; subtitle?: string; href: string };

const LIMIT = 6;

function like(q: string) {
  return `%${q.replace(/[%_\\]/g, "\\$&")}%`;
}

function fuzzy(col: SQL | Parameters<typeof ilike>[0], q: string): SQL {
  return or(ilike(col as never, like(q)), sql`${col} % ${q}`)!;
}

function snippet(text: string | null, q: string): string | undefined {
  if (!text) return undefined;
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return undefined;
  const start = Math.max(0, i - 40);
  return `${start ? "…" : ""}${text.slice(start, i + q.length + 60).replace(/\s+/g, " ")}…`;
}

export async function globalSearch(ctx: Pick<AuthContext, "user" | "isAdmin">, raw: string): Promise<SearchHit[]> {
  const q = raw.trim().slice(0, 100);
  if (q.length < 2) return [];
  const uid = ctx.user.id;
  const [opps, profs, projs, docs, versions, drafts, stmts, oppNotes, profNotes] = await Promise.all([
    db
      .select({ id: opportunities.id, title: opportunities.title, institution: opportunities.institution })
      .from(savedOpportunities)
      .innerJoin(opportunities, eq(opportunities.id, savedOpportunities.opportunityId))
      .where(and(eq(savedOpportunities.userId, uid), or(fuzzy(opportunities.title, q), ilike(opportunities.institution, like(q)))))
      .orderBy(sql`similarity(${opportunities.title}, ${q}) desc`)
      .limit(LIMIT),
    db
      .select({ id: professors.id, name: professors.fullName, university: professors.university })
      .from(outreach)
      .innerJoin(professors, eq(professors.id, outreach.professorId))
      .where(and(eq(outreach.userId, uid), or(fuzzy(professors.fullName, q), ilike(professors.university, like(q)))))
      .orderBy(sql`similarity(${professors.fullName}, ${q}) desc`)
      .limit(LIMIT),
    db.select({ id: projects.id, title: projects.title, summary: projects.summary }).from(projects).where(and(eq(projects.userId, uid), or(fuzzy(projects.title, q), ilike(projects.summary, like(q))))).limit(LIMIT),
    db
      .select({ id: documents.id, name: documents.name, text: documents.text })
      .from(documents)
      .where(and(eq(documents.userId, uid), or(fuzzy(documents.name, q), ilike(documents.text, like(q)))))
      .limit(LIMIT),
    db
      .select({ cvId: cvVersions.cvId, number: cvVersions.number, name: cvVersions.name, cvName: cvs.name })
      .from(cvVersions)
      .innerJoin(cvs, eq(cvs.id, cvVersions.cvId))
      .where(and(eq(cvVersions.userId, uid), or(ilike(cvVersions.name, like(q)), ilike(cvs.name, like(q)))))
      .limit(LIMIT),
    db
      .select({ id: emailDrafts.id, subject: emailDrafts.subject, professorId: emailDrafts.professorId, body: emailDrafts.body })
      .from(emailDrafts)
      .where(and(eq(emailDrafts.userId, uid), or(ilike(emailDrafts.subject, like(q)), ilike(emailDrafts.body, like(q)))))
      .limit(LIMIT),
    db.select({ id: statements.id, title: statements.title }).from(statements).where(and(eq(statements.userId, uid), ilike(statements.title, like(q)))).limit(LIMIT),
    db
      .select({ id: opportunities.id, title: opportunities.title, notes: savedOpportunities.notes })
      .from(savedOpportunities)
      .innerJoin(opportunities, eq(opportunities.id, savedOpportunities.opportunityId))
      .where(and(eq(savedOpportunities.userId, uid), ilike(savedOpportunities.notes, like(q))))
      .limit(LIMIT),
    db
      .select({ id: professors.id, name: professors.fullName, notes: outreach.notes })
      .from(outreach)
      .innerJoin(professors, eq(professors.id, outreach.professorId))
      .where(and(eq(outreach.userId, uid), ilike(outreach.notes, like(q))))
      .limit(LIMIT),
  ]);
  const hits: SearchHit[] = [
    ...opps.map((o) => ({ group: "Opportunities", title: o.title, subtitle: o.institution ?? undefined, href: `/dashboard/opportunities/${o.id}` })),
    ...profs.map((p) => ({ group: "Professors", title: p.name, subtitle: p.university, href: `/dashboard/professors/${p.id}` })),
    ...projs.map((p) => ({ group: "Projects", title: p.title, subtitle: p.summary ?? undefined, href: `/dashboard/projects/${p.id}` })),
    ...docs.map((d) => ({ group: "Documents", title: d.name, subtitle: snippet(d.text, q), href: `/dashboard/documents/${d.id}` })),
    ...versions.map((v) => ({ group: "CVs", title: `${v.cvName} · v${v.number}`, subtitle: v.name, href: `/dashboard/cvs/${v.cvId}?v=${v.number}` })),
    ...stmts.map((s) => ({ group: "Statements", title: s.title, href: `/dashboard/cvs/statements/${s.id}` })),
    ...drafts.map((d) => ({ group: "Email drafts", title: d.subject || "(no subject)", subtitle: snippet(d.body, q), href: `/dashboard/professors/${d.professorId}/email?draft=${d.id}` })),
    ...oppNotes.map((n) => ({ group: "Notes", title: n.title, subtitle: snippet(n.notes, q), href: `/dashboard/opportunities/${n.id}` })),
    ...profNotes.map((n) => ({ group: "Notes", title: n.name, subtitle: snippet(n.notes, q), href: `/dashboard/professors/${n.id}?view=outreach` })),
  ];
  if (ctx.isAdmin) {
    const [us, catOpps, catProfs] = await Promise.all([
      db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(or(ilike(users.email, like(q)), fuzzy(users.name, q))).limit(LIMIT),
      db.select({ id: opportunities.id, title: opportunities.title }).from(opportunities).where(and(eq(opportunities.visibility, "catalog"), isNull(opportunities.mergedInto), fuzzy(opportunities.title, q))).limit(LIMIT),
      db.select({ id: professors.id, name: professors.fullName, university: professors.university }).from(professors).where(and(eq(professors.visibility, "catalog"), isNull(professors.mergedInto), fuzzy(professors.fullName, q))).limit(LIMIT),
    ]);
    hits.push(
      ...us.map((u) => ({ group: "Users (admin)", title: u.name, subtitle: u.email, href: `/dashboard/admin/users/${u.id}` })),
      ...catOpps.map((o) => ({ group: "Catalog (admin)", title: o.title, href: `/dashboard/admin/catalog/${o.id}` })),
      ...catProfs.map((p) => ({ group: "Catalog (admin)", title: p.name, subtitle: p.university, href: `/dashboard/admin/catalog/professors/${p.id}` })),
    );
  }
  return hits;
}
