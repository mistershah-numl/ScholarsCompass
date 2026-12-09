/**
 * BP §8.2 IDOR suite: for every resource type, user B cannot read or change user A's
 * record by guessing its id. Every service function is called as B with A's ids.
 */
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { exportDownloadUrl } from "@/lib/account/export-zip";
import { createKey, deleteKey, getOwnedKey } from "@/lib/ai/keys";
import { registerUser } from "@/lib/auth/service";
import { createThread, decideProposal, listMessages, rateMessage, renameThread } from "@/lib/chat";
import { createFromTemplate, deleteVersion, getVersion, renameVersion, saveDraft } from "@/lib/cv";
import { db } from "@/lib/db";
import { chatMessages, dataExports, documents, emailDrafts, mailboxConnections, mailboxThreads, outreach, paymentRequests, savedOpportunities } from "@/lib/db/schema";
import { deleteDocument, editDocumentText, getDocument, updateDocumentMeta } from "@/lib/documents";
import { addLink, linksOf, removeLink } from "@/lib/links";
import { acceptSuggestion, deleteImported, getConnection, linkThread, listThreads } from "@/lib/mailbox";
import { createPrivateOpportunity, getOpportunity, updateTracking } from "@/lib/opportunities";
import { opportunityFormDefaults } from "@/lib/opportunities/form-defaults";
import { opportunityFormSchema } from "@/lib/opportunities/schemas";
import { getMyPayment, savePlan, startPayment, submitProof } from "@/lib/plans";
import { addOutreachNote, createPrivateProfessor, getProfessor, saveProfessor, updateOutreach } from "@/lib/professors";
import { getDraft, updateDraft } from "@/lib/professors/drafts";
import { professorFormSchema } from "@/lib/professors/schemas";
import { createProject, deleteProject, getProject, updateProject } from "@/lib/projects";
import { projectSchema } from "@/lib/projects/schemas";
import { createStatement, getStatement, saveEditedVersion } from "@/lib/statements";
import { hasTestDb, resetDatabase } from "@/tests/helpers/db";

const PASSWORD = "correct horse battery staple";
const noFetch = async (url: string) => ({ ok: false as const, url, reason: "network" as const, message: "offline" });

describe.skipIf(!hasTestDb)("BP §8.2: no IDOR on any resource", () => {
  let a: string;
  let b: string;
  beforeEach(async () => {
    await resetDatabase();
    delete process.env.LATEX_WORKER_URL;
    a = (await registerUser({ email: "a@example.com", name: "A", password: PASSWORD, consumeInvite: false })).id;
    b = (await registerUser({ email: "b@example.com", name: "B", password: PASSWORD, consumeInvite: false })).id;
  });

  it("private opportunities, tracking and notes", async () => {
    const form = opportunityFormSchema.parse({ ...opportunityFormDefaults(null), title: "Secret program", type: "program", officialUrl: "https://example.edu/secret" });
    const { id } = await createPrivateOpportunity(a, form);
    expect(await getOpportunity(b, id)).toBeNull();
    await db.insert(savedOpportunities).values({ userId: a, opportunityId: id });
    const [saved] = await db.select().from(savedOpportunities).where(eq(savedOpportunities.userId, a));
    await expect(updateTracking(b, saved.id, { notes: "hijack" })).rejects.toThrow();
    expect((await db.select().from(savedOpportunities).where(eq(savedOpportunities.id, saved.id)))[0].notes).toBeNull();
  });

  it("private professors, outreach, notes and email drafts", async () => {
    const form = professorFormSchema.parse({ fullName: "Ada Byron", university: "Example University", profileUrl: "https://cs.example.edu/ada", title: "unknown", department: "", lab: "", labUrl: "", country: "", city: "", researchAreas: [], researchSummary: "", emails: [], supervisionLanguages: [], applicationInstructions: "", doNotEmail: false });
    const { id } = await createPrivateProfessor(a, form, noFetch);
    expect(await getProfessor(b, id)).toBeNull();
    const { outreachId } = await saveProfessor(a, id);
    await expect(addOutreachNote(b, outreachId, "hijack")).rejects.toThrow();
    await expect(updateOutreach(b, outreachId, { priority: "A", followUpAt: "", nextAction: "", notes: "x" })).rejects.toThrow();
    expect((await db.select().from(outreach).where(eq(outreach.id, outreachId)))[0].notes).toBeNull();
    const [draft] = await db.insert(emailDrafts).values({ userId: a, professorId: id, purpose: "first_contact", subject: "Hi", body: "Hello", language: "English" } as never).returning();
    expect(await getDraft(b, draft.id)).toBeNull();
    await expect(updateDraft(b, draft.id, { subject: "x", body: "y" })).rejects.toThrow();
  });

  it("documents", async () => {
    const [doc] = await db.insert(documents).values({ userId: a, name: "cv.pdf", category: "cv", kind: "pdf", mimeType: "application/pdf", storageKey: `${a}/documents/x/v1-cv.pdf`, sizeBytes: 10, status: "ready", text: "private" }).returning();
    expect(await getDocument(b, doc.id)).toBeNull();
    await expect(editDocumentText(b, doc.id, "hijack")).rejects.toThrow();
    await expect(updateDocumentMeta(b, doc.id, { name: "x", category: "other", customLabel: "", notes: "" })).rejects.toThrow();
    await expect(deleteDocument(b, doc.id)).rejects.toThrow();
    expect((await getDocument(a, doc.id))?.text).toBe("private");
  });

  it("projects, links, CV versions and statements", async () => {
    const p = await createProject(a, projectSchema.parse({ title: "Thesis" }));
    expect(await getProject(b, p.id)).toBeNull();
    await expect(updateProject(b, p.id, projectSchema.parse({ title: "hijack" }))).rejects.toThrow();
    await deleteProject(b, p.id);
    expect(await getProject(a, p.id)).not.toBeNull();

    const q = await createProject(a, projectSchema.parse({ title: "Other" }));
    await addLink(a, { type: "project", id: p.id }, { type: "project", id: q.id });
    const [link] = await linksOf(a, "project", p.id);
    await removeLink(b, link.linkId);
    expect(await linksOf(a, "project", p.id)).toHaveLength(1);

    const v = await createFromTemplate(a, "academic");
    expect(await getVersion(b, v.id)).toBeNull();
    await expect(renameVersion(b, v.id, "x")).rejects.toThrow();
    await expect(saveDraft(b, v.cvId, 1, { "main.tex": "x" })).rejects.toThrow();
    await expect(deleteVersion(b, v.id)).rejects.toThrow();

    const s = await createStatement(a, { type: "sop", title: "SOP", target: null, wordLimit: null, prompts: "" });
    expect(await getStatement(b, s.id)).toBeNull();
    await expect(saveEditedVersion(b, s.id, "x")).rejects.toThrow();
  });

  it("chats", async () => {
    const t = await createThread(a, "coach", null, "general");
    const [m] = await db.insert(chatMessages).values({ threadId: t.id, role: "assistant", content: "secret", parts: { proposals: [{ id: crypto.randomUUID(), kind: "create_reminder", summary: "x", input: { title: "x", dueDate: "2027-01-01" }, status: "pending" }] } }).returning();
    await expect(listMessages(b, t.id)).rejects.toThrow();
    await renameThread(b, t.id, "hijack").catch(() => undefined);
    await expect(rateMessage(b, m.id, 1)).rejects.toThrow();
    await expect(decideProposal(b, m.id, m.parts.proposals![0].id, true)).rejects.toThrow();
    expect((await listMessages(a, t.id))[0].rating).toBeNull();
  });

  it("API keys", async () => {
    const key = await createKey({ owner: { type: "user", userId: a }, provider: "anthropic", label: "Mine", secret: "sk-ant-user-1111111111111111111USER", createdBy: a });
    expect(await getOwnedKey({ type: "user", userId: b }, key.id)).toBeNull();
    await expect(deleteKey({ type: "user", userId: b }, key.id)).rejects.toThrow();
    expect(await getOwnedKey({ type: "user", userId: a }, key.id)).not.toBeNull();
  });

  it("payments and data exports", async () => {
    const planId = await savePlan(null, { name: "Pro", description: null, active: true, sortOrder: 0, priceAmount: 10, currency: "USD", durationDays: 30, creditsGeneral: 10, creditsCoach: 0, storageQuotaMb: null, deepDiscovery: true, autoRecommendations: true, maxRunsPerDay: null, recommended: false });
    const p = await startPayment(a, planId);
    expect(await getMyPayment(b, p.id)).toBeNull();
    await expect(submitProof(b, p.id, { amountPaid: 10, currencyPaid: "USD", accountId: crypto.randomUUID(), transactionId: "TX1", paidOn: "2026-12-01", note: "", proof: null })).rejects.toThrow();
    expect((await db.select().from(paymentRequests).where(eq(paymentRequests.id, p.id)))[0].status).toBe("draft");
    const [ex] = await db.insert(dataExports).values({ userId: a, status: "ready", storageKey: `${a}/exports/x.zip`, expiresAt: new Date(Date.now() + 3600_000) }).returning();
    expect(await exportDownloadUrl(b, ex.id)).toBeNull();
  });

  it("mailbox connections and imported threads", async () => {
    const [conn] = await db.insert(mailboxConnections).values({ userId: a, provider: "gmail", label: "Gmail", accountEmail: "a@gmail.com", tokens: { v: 1, iv: "x", tag: "x", ct: "x" }, settings: { keywords: ["PhD"], since: "2025-01-01", domains: [] }, disclosureAcceptedAt: new Date() }).returning();
    const [t] = await db
      .insert(mailboxThreads)
      .values({ connectionId: conn.id, userId: a, providerThreadId: "t1", recipientEmail: "p@uni.edu", recipientDomain: "uni.edu", subject: "Hi", body: "Hello", firstSentAt: new Date(), lastSentAt: new Date(), sentCount: 1, suggestion: "pending", suggestedStatus: "replied" })
      .returning();
    expect(await getConnection(b, conn.id)).toBeNull();
    expect(await listThreads(b)).toEqual([]);
    await expect(acceptSuggestion(b, t.id)).rejects.toThrow();
    await expect(linkThread(b, t.id, crypto.randomUUID())).rejects.toThrow();
    await expect(deleteImported(b, conn.id)).rejects.toThrow();
    expect(await listThreads(a)).toHaveLength(1);
  });
});
