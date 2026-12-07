import "server-only";
import { and, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { cvVersions, cvs, documents, emailDrafts, entityLinks, professors, projects, statements } from "@/lib/db/schema";
import { getOpportunity, listOpportunities } from "@/lib/opportunities";
import { getProfessor, visibleProf } from "@/lib/professors";
import { linkAllowed, orderPair, type LinkType } from "./constants";

/**
 * Bidirectional links (SPEC §K.2): one row per pair, shown on both sides, removed
 * everywhere at once. Every endpoint must belong to (or be visible to) the user.
 */

export class LinkError extends Error {}
export type LinkedItem = { linkId: string; type: LinkType; id: string; title: string; href: string; highlight: boolean };

/** Title and link for one endpoint, or null when the user can't see it. */
export async function describe(userId: string, type: LinkType, id: string): Promise<{ title: string; href: string } | null> {
  switch (type) {
    case "project": {
      const [r] = await db.select({ t: projects.title }).from(projects).where(and(eq(projects.id, id), eq(projects.userId, userId)));
      return r ? { title: r.t, href: `/dashboard/projects/${id}` } : null;
    }
    case "document": {
      const [r] = await db.select({ t: documents.name }).from(documents).where(and(eq(documents.id, id), eq(documents.userId, userId)));
      return r ? { title: r.t, href: `/dashboard/documents/${id}` } : null;
    }
    case "cv_version": {
      const [r] = await db.select({ t: cvVersions.name, n: cvVersions.number, cv: cvVersions.cvId }).from(cvVersions).where(and(eq(cvVersions.id, id), eq(cvVersions.userId, userId)));
      return r ? { title: `${r.t} (v${r.n})`, href: `/dashboard/cvs/${r.cv}?v=${r.n}` } : null;
    }
    case "email_draft": {
      const [r] = await db.select({ t: emailDrafts.subject, p: emailDrafts.professorId }).from(emailDrafts).where(and(eq(emailDrafts.id, id), eq(emailDrafts.userId, userId)));
      return r ? { title: r.t || "(no subject)", href: `/dashboard/professors/${r.p}/email?draft=${id}` } : null;
    }
    case "statement": {
      const [r] = await db.select({ t: statements.title }).from(statements).where(and(eq(statements.id, id), eq(statements.userId, userId)));
      return r ? { title: r.t, href: `/dashboard/cvs/statements/${id}` } : null;
    }
    case "opportunity": {
      const f = await getOpportunity(userId, id);
      return f ? { title: f.opp.title, href: `/dashboard/opportunities/${id}` } : null;
    }
    case "professor": {
      const f = await getProfessor(userId, id);
      return f ? { title: f.prof.fullName, href: `/dashboard/professors/${id}` } : null;
    }
  }
}

export async function addLink(userId: string, from: { type: LinkType; id: string }, to: { type: LinkType; id: string }): Promise<void> {
  if (from.type === to.type && from.id === to.id) throw new LinkError("An item can't link to itself.");
  if (!linkAllowed(from.type, to.type)) throw new LinkError("These items can't be linked.");
  if (!(await describe(userId, from.type, from.id)) || !(await describe(userId, to.type, to.id))) throw new LinkError("This item is not available.");
  const [a, b] = orderPair(from, to);
  await db.insert(entityLinks).values({ userId, aType: a.type, aId: a.id, bType: b.type, bId: b.id }).onConflictDoNothing();
}

export async function removeLink(userId: string, linkId: string): Promise<void> {
  await db.delete(entityLinks).where(and(eq(entityLinks.id, linkId), eq(entityLinks.userId, userId)));
}

export async function setHighlight(userId: string, linkId: string, highlight: boolean): Promise<void> {
  await db.update(entityLinks).set({ highlight }).where(and(eq(entityLinks.id, linkId), eq(entityLinks.userId, userId)));
}

/** Remove every link touching an item (it was deleted). */
export async function removeLinksFor(userId: string, type: LinkType, id: string): Promise<void> {
  await db
    .delete(entityLinks)
    .where(and(eq(entityLinks.userId, userId), or(and(eq(entityLinks.aType, type), eq(entityLinks.aId, id)), and(eq(entityLinks.bType, type), eq(entityLinks.bId, id)))));
}

/** Everything linked to an item, from either side, described for display. Dead links are skipped. */
export async function linksOf(userId: string, type: LinkType, id: string): Promise<LinkedItem[]> {
  const rows = await db
    .select()
    .from(entityLinks)
    .where(and(eq(entityLinks.userId, userId), or(and(eq(entityLinks.aType, type), eq(entityLinks.aId, id)), and(eq(entityLinks.bType, type), eq(entityLinks.bId, id)))));
  const out: LinkedItem[] = [];
  for (const r of rows) {
    const other = r.aType === type && r.aId === id ? { type: r.bType, id: r.bId } : { type: r.aType, id: r.aId };
    const d = await describe(userId, other.type, other.id);
    if (d) out.push({ linkId: r.id, type: other.type, id: other.id, title: d.title, href: d.href, highlight: r.highlight });
  }
  return out.sort((x, y) => x.type.localeCompare(y.type) || x.title.localeCompare(y.title));
}

/** Projects linked to a target and marked as highlights (SPEC §K.2: pre-selected when tailoring). */
export async function highlightedProjects(userId: string, target: { type: "opportunity" | "professor"; id: string }) {
  const links = await linksOf(userId, target.type, target.id);
  const ids = links.filter((l) => l.type === "project" && l.highlight).map((l) => l.id);
  if (!ids.length) return [];
  return db.select().from(projects).where(and(eq(projects.userId, userId), inArray(projects.id, ids)));
}

/** Type-ahead for the "Linked items" picker. */
export async function searchLinkable(userId: string, type: LinkType, q: string): Promise<{ id: string; title: string }[]> {
  const like = `%${q.trim().replace(/[%_\\]/g, "\\$&")}%`;
  switch (type) {
    case "project":
      return db.select({ id: projects.id, title: projects.title }).from(projects).where(and(eq(projects.userId, userId), ilike(projects.title, like))).limit(10);
    case "document":
      return db.select({ id: documents.id, title: documents.name }).from(documents).where(and(eq(documents.userId, userId), ilike(documents.name, like))).limit(10);
    case "cv_version":
      return db
        .select({ id: cvVersions.id, title: sql<string>`${cvs.name} || ' · ' || ${cvVersions.name} || ' (v' || ${cvVersions.number} || ')'` })
        .from(cvVersions)
        .innerJoin(cvs, eq(cvs.id, cvVersions.cvId))
        .where(and(eq(cvVersions.userId, userId), or(ilike(cvVersions.name, like), ilike(cvs.name, like))))
        .limit(10);
    case "email_draft":
      return db.select({ id: emailDrafts.id, title: emailDrafts.subject }).from(emailDrafts).where(and(eq(emailDrafts.userId, userId), ilike(emailDrafts.subject, like))).limit(10);
    case "statement":
      return db.select({ id: statements.id, title: statements.title }).from(statements).where(and(eq(statements.userId, userId), ilike(statements.title, like))).limit(10);
    case "opportunity":
      return (await listOpportunities(userId, { q }, { limit: 10 })).rows.map((r) => ({ id: r.opp.id, title: r.opp.title }));
    case "professor":
      return db
        .select({ id: professors.id, title: sql<string>`${professors.fullName} || ' · ' || ${professors.university}` })
        .from(professors)
        .where(and(visibleProf(userId), ilike(professors.fullName, like)))
        .limit(10);
  }
}
