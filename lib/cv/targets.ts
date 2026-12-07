import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { opportunities, outreach, professors, savedOpportunities } from "@/lib/db/schema";

/** Targets a CV or statement can be made for: the user's saved opportunities and professors. */
export async function targetOptions(userId: string): Promise<{ value: string; label: string }[]> {
  const [opps, profs] = await Promise.all([
    db
      .select({ id: opportunities.id, title: opportunities.title, institution: opportunities.institution })
      .from(savedOpportunities)
      .innerJoin(opportunities, eq(opportunities.id, savedOpportunities.opportunityId))
      .where(and(eq(savedOpportunities.userId, userId), isNull(savedOpportunities.archivedAt)))
      .limit(100),
    db.select({ id: professors.id, name: professors.fullName, university: professors.university }).from(outreach).innerJoin(professors, eq(professors.id, outreach.professorId)).where(eq(outreach.userId, userId)).limit(150),
  ]);
  return [
    ...opps.map((o) => ({ value: `opportunity:${o.id}`, label: `${o.title}${o.institution ? ` · ${o.institution}` : ""}` })),
    ...profs.map((p) => ({ value: `professor:${p.id}`, label: `Prof. ${p.name} · ${p.university}` })),
  ];
}
