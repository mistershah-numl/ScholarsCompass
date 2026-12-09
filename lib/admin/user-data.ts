import "server-only";
import { desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { cvVersions, cvs, documents, emailDrafts, opportunities, outreach, paymentRequests, plans, professors, projects, savedOpportunities, statements } from "@/lib/db/schema";

/** "Everything about this user" for the admin user page (BP §5.2). */
export async function adminUserData(userId: string) {
  const [saved, outreachRows, docs, projs, versions, stmts, drafts, payments] = await Promise.all([
    db.select({ id: opportunities.id, title: opportunities.title, status: savedOpportunities.status, updatedAt: savedOpportunities.updatedAt }).from(savedOpportunities).innerJoin(opportunities, eq(opportunities.id, savedOpportunities.opportunityId)).where(eq(savedOpportunities.userId, userId)).orderBy(desc(savedOpportunities.updatedAt)).limit(100),
    db.select({ id: professors.id, name: professors.fullName, university: professors.university, status: outreach.status, lastContactedAt: outreach.lastContactedAt }).from(outreach).innerJoin(professors, eq(professors.id, outreach.professorId)).where(eq(outreach.userId, userId)).orderBy(desc(outreach.updatedAt)).limit(150),
    db.select({ id: documents.id, name: documents.name, category: documents.category, status: documents.status, sizeBytes: documents.sizeBytes, chars: documents.textVersion, createdAt: documents.createdAt, text: documents.text }).from(documents).where(eq(documents.userId, userId)).orderBy(desc(documents.createdAt)).limit(100),
    db.select({ id: projects.id, title: projects.title, summary: projects.summary, updatedAt: projects.updatedAt }).from(projects).where(eq(projects.userId, userId)).orderBy(desc(projects.updatedAt)).limit(100),
    db.select({ id: cvVersions.id, cvName: cvs.name, number: cvVersions.number, name: cvVersions.name, status: cvVersions.compileStatus, pdfKey: cvVersions.pdfKey, createdAt: cvVersions.createdAt }).from(cvVersions).innerJoin(cvs, eq(cvs.id, cvVersions.cvId)).where(eq(cvVersions.userId, userId)).orderBy(desc(cvVersions.createdAt)).limit(100),
    db.select({ id: statements.id, title: statements.title, type: statements.type, updatedAt: statements.updatedAt }).from(statements).where(eq(statements.userId, userId)).orderBy(desc(statements.updatedAt)).limit(100),
    db.select({ id: emailDrafts.id, subject: emailDrafts.subject, sentAt: emailDrafts.sentAt, updatedAt: emailDrafts.updatedAt }).from(emailDrafts).where(eq(emailDrafts.userId, userId)).orderBy(desc(emailDrafts.updatedAt)).limit(100),
    db.select({ id: paymentRequests.id, reference: paymentRequests.reference, status: paymentRequests.status, amount: paymentRequests.amountExpected, currency: paymentRequests.currency, plan: plans.name, createdAt: paymentRequests.createdAt }).from(paymentRequests).innerJoin(plans, eq(plans.id, paymentRequests.planId)).where(eq(paymentRequests.userId, userId)).orderBy(desc(paymentRequests.createdAt)).limit(100),
  ]);
  return { saved, outreach: outreachRows, docs, projects: projs, versions, statements: stmts, drafts, payments };
}
