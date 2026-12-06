import "server-only";
import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import { logger } from "@/lib/logger";
import { db } from "@/lib/db";
import { opportunities, opportunityDeadlines, savedOpportunities } from "@/lib/db/schema";
import { textContains } from "@/lib/net/html";
import { createPageReader, type Page, type ReadPage } from "@/lib/net/page-reader";
import { notify } from "@/lib/notifications";
import type { LinkStatus } from "./constants";

/**
 * Link checking (SPEC §F.4): 200 after at most 5 redirects, not a soft 404, and
 * the page still contains the fact it supports (title or a quoted deadline).
 */
export function classifyLink(page: Page, expect: { title: string; quotes: string[] }): { status: LinkStatus; finalUrl: string | null; message: string } {
  if (!page.ok) {
    if (page.reason === "robots" || page.reason === "blocked") return { status: "blocked", finalUrl: null, message: page.message };
    if (page.reason === "unsupported" && page.status && page.status < 400) return { status: "valid", finalUrl: null, message: "The link works (not a web page, so its content was not compared)." };
    return { status: "broken", finalUrl: null, message: page.message };
  }
  const stillThere = textContains(page.text, expect.title) || textContains(page.title, expect.title) || expect.quotes.some((q) => textContains(page.text, q));
  if (!stillThere) return { status: "changed", finalUrl: page.finalUrl, message: "The page no longer mentions this opportunity. It needs review." };
  return page.redirected
    ? { status: "redirected", finalUrl: page.finalUrl, message: "The link moved; it works at its new address." }
    : { status: "valid", finalUrl: page.finalUrl, message: "The link works and still describes this opportunity." };
}

export async function recheckOpportunity(id: string, readPage: ReadPage = createPageReader()): Promise<{ status: LinkStatus; message: string }> {
  const [opp] = await db.select().from(opportunities).where(and(eq(opportunities.id, id), isNull(opportunities.mergedInto))).limit(1);
  if (!opp) throw new Error("not found");
  const deadlines = await db.select({ q: opportunityDeadlines.sourceText }).from(opportunityDeadlines).where(eq(opportunityDeadlines.opportunityId, id));
  const page = await readPage(opp.officialUrl);
  const result = classifyLink(page, {
    title: opp.title,
    quotes: [...deadlines.map((d) => d.q ?? ""), ...opp.sources.map((s) => s.quote)].filter((q) => q.length >= 8).slice(0, 20),
  });
  const now = new Date();
  const worse = (result.status === "broken" || result.status === "changed") && opp.linkStatus !== result.status;
  await db
    .update(opportunities)
    .set({
      linkStatus: result.status,
      finalUrl: result.finalUrl ?? opp.finalUrl,
      linkCheckedAt: now,
      lastCheckedAt: now,
      verificationStatus: result.status === "broken" || result.status === "changed" ? "needs_review" : opp.verificationStatus === "needs_review" ? "verified" : opp.verificationStatus,
      updatedAt: now,
    })
    .where(eq(opportunities.id, id));
  if (worse && opp.visibility === "catalog") {
    const savers = await db.select({ userId: savedOpportunities.userId }).from(savedOpportunities).where(eq(savedOpportunities.opportunityId, id));
    await Promise.all(
      savers.map((s) =>
        notify(s.userId, {
          kind: "opportunity.link",
          title: result.status === "broken" ? `Link broken: ${opp.title}` : `Page changed: ${opp.title}`,
          body: result.message,
          link: `/dashboard/opportunities/${id}`,
        }),
      ),
    );
  }
  return { status: result.status, message: result.message };
}

/**
 * Weekly job (SPEC §F.4): re-check saved opportunities not checked in 6 days,
 * oldest first. Returns whether more remain so the job can continue in batches.
 */
export async function recheckSavedOpportunities(options: { limit: number; readPage?: ReadPage }): Promise<{ checked: number; more: boolean }> {
  const cutoff = new Date(Date.now() - 6 * 24 * 60 * 60 * 1000);
  const rows = await db
    .selectDistinct({ id: opportunities.id, checkedAt: opportunities.linkCheckedAt })
    .from(opportunities)
    .innerJoin(savedOpportunities, eq(savedOpportunities.opportunityId, opportunities.id))
    .where(and(isNull(opportunities.mergedInto), or(isNull(opportunities.linkCheckedAt), lt(opportunities.linkCheckedAt, cutoff))))
    .orderBy(sql`${opportunities.linkCheckedAt} asc nulls first`)
    .limit(options.limit + 1);
  const batch = rows.slice(0, options.limit);
  const readPage = options.readPage ?? createPageReader();
  for (const r of batch) {
    try {
      await recheckOpportunity(r.id, readPage);
    } catch (error) {
      logger.warn({ err: error, id: r.id }, "weekly opportunity re-check failed");
      // Mark it checked so one bad record cannot stall the batch.
      await db.update(opportunities).set({ linkCheckedAt: new Date() }).where(eq(opportunities.id, r.id));
    }
  }
  return { checked: batch.length, more: rows.length > options.limit };
}
