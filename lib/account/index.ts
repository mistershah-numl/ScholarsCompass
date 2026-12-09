import "server-only";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { randomToken, sha256 } from "@/lib/crypto/secretbox";
import { db } from "@/lib/db";
import {
  aiUsage,
  apiKeys,
  auditEvents,
  documents,
  emailChangeTokens,
  mailboxConnections,
  mailboxThreads,
  notifications,
  oauthAccounts,
  profiles,
  sessions,
  users,
  userTotp,
} from "@/lib/db/schema";
import { logger } from "@/lib/logger";
import { deletePrefix, isStorageConfigured } from "@/lib/storage";

export class AccountActionError extends Error {}

// --- Email change (SPEC §D.3) ----------------------------------------------------

export const EMAIL_CHANGE_TTL_MS = 60 * 60 * 1000;

export async function createEmailChangeToken(userId: string, newEmail: string, now = Date.now()): Promise<string> {
  const token = randomToken(32);
  // One pending change at a time: older links stop working.
  await db.delete(emailChangeTokens).where(eq(emailChangeTokens.userId, userId));
  await db.insert(emailChangeTokens).values({ id: sha256(token), userId, newEmail, expiresAt: new Date(now + EMAIL_CHANGE_TTL_MS) });
  return token;
}

/** Apply a pending email change. Single-use; fails if the address was taken meanwhile. */
export async function confirmEmailChange(token: string, now = new Date()): Promise<{ userId: string; oldEmail: string; newEmail: string }> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(emailChangeTokens)
      .set({ usedAt: now })
      .where(and(eq(emailChangeTokens.id, sha256(token)), isNull(emailChangeTokens.usedAt), gt(emailChangeTokens.expiresAt, now)))
      .returning();
    if (!row) throw new AccountActionError("This link is invalid or has expired. Start the email change again from Settings.");
    const [user] = await tx.select({ email: users.email }).from(users).where(eq(users.id, row.userId));
    if (!user) throw new AccountActionError("This account no longer exists.");
    const [taken] = await tx.select({ id: users.id }).from(users).where(eq(users.email, row.newEmail));
    if (taken) throw new AccountActionError("Another account already uses this email.");
    await tx.update(users).set({ email: row.newEmail, emailVerifiedAt: now, updatedAt: now }).where(eq(users.id, row.userId));
    return { userId: row.userId, oldEmail: user.email, newEmail: row.newEmail };
  });
}

// --- Export my data (SPEC §O.3) ------------------------------------------------------

/** Everything this user owns, as JSON. Secrets (key ciphertext, TOTP, password hash) are never included. */
export async function exportUserData(userId: string) {
  const [user] = await db
    .select({ id: users.id, email: users.email, name: users.name, createdAt: users.createdAt, emailVerifiedAt: users.emailVerifiedAt, status: users.status })
    .from(users)
    .where(eq(users.id, userId));
  const [profile, keys, usage, notes, userSessions, oauth, audit, totp] = await Promise.all([
    db.select().from(profiles).where(eq(profiles.userId, userId)),
    db
      .select({ id: apiKeys.id, provider: apiKeys.provider, label: apiKeys.label, last4: apiKeys.last4, status: apiKeys.status, monthlyCapUsd: apiKeys.monthlyCapUsd, createdAt: apiKeys.createdAt, lastUsedAt: apiKeys.lastUsedAt })
      .from(apiKeys)
      .where(and(eq(apiKeys.ownerType, "user"), eq(apiKeys.userId, userId))),
    db
      .select({ createdAt: aiUsage.createdAt, feature: aiUsage.feature, provider: aiUsage.provider, model: aiUsage.model, keySource: aiUsage.keySource, tokensIn: aiUsage.tokensIn, tokensOut: aiUsage.tokensOut, estCostUsd: aiUsage.estCostUsd, status: aiUsage.status })
      .from(aiUsage)
      .where(eq(aiUsage.userId, userId))
      .orderBy(desc(aiUsage.createdAt)),
    db.select().from(notifications).where(eq(notifications.userId, userId)).orderBy(desc(notifications.createdAt)),
    db.select({ createdAt: sessions.createdAt, lastSeenAt: sessions.lastSeenAt, ip: sessions.ip, userAgent: sessions.userAgent }).from(sessions).where(eq(sessions.userId, userId)),
    db.select({ provider: oauthAccounts.provider, createdAt: oauthAccounts.createdAt }).from(oauthAccounts).where(eq(oauthAccounts.userId, userId)),
    db
      .select({ createdAt: auditEvents.createdAt, action: auditEvents.action, ip: auditEvents.ip })
      .from(auditEvents)
      .where(eq(auditEvents.actorId, userId))
      .orderBy(desc(auditEvents.createdAt))
      .limit(5000),
    db.select({ enabledAt: userTotp.enabledAt }).from(userTotp).where(eq(userTotp.userId, userId)),
  ]);
  const docs = await db
    .select({ name: documents.name, category: documents.category, customLabel: documents.customLabel, notes: documents.notes, mimeType: documents.mimeType, sizeBytes: documents.sizeBytes, pages: documents.pages, isDefaultCv: documents.isDefaultCv, text: documents.text, createdAt: documents.createdAt })
    .from(documents)
    .where(eq(documents.userId, userId));
  const [mailboxes, mailThreads] = await Promise.all([
    db
      .select({ id: mailboxConnections.id, provider: mailboxConnections.provider, label: mailboxConnections.label, accountEmail: mailboxConnections.accountEmail, status: mailboxConnections.status, settings: mailboxConnections.settings, lastSyncedAt: mailboxConnections.lastSyncedAt, createdAt: mailboxConnections.createdAt })
      .from(mailboxConnections)
      .where(eq(mailboxConnections.userId, userId)),
    db.select().from(mailboxThreads).where(eq(mailboxThreads.userId, userId)),
  ]);
  return {
    format: "scholar-compass-export",
    version: 1,
    exportedAt: new Date().toISOString(),
    note: "API key values, mailbox tokens, passwords and two-factor secrets are never exported.",
    account: { ...user, twoFactorEnabled: Boolean(totp[0]?.enabledAt), signInProviders: oauth },
    profile: profile[0] ?? null,
    apiKeys: keys,
    aiUsage: usage,
    notifications: notes,
    sessions: userSessions,
    activity: audit,
    documents: { note: "File contents are not in this export; download them from Documents.", items: docs },
    ...(await ownedRecords(userId)),
    mailboxes: mailboxes.map((m) => ({ ...m, threads: mailThreads.filter((t) => t.connectionId === m.id) })),
  };
}

// --- Delete my account (BP §9) ----------------------------------------------------

/**
 * Hard-delete the user: their files, then their row (every owned table cascades).
 * AI usage rows lose their user link (anonymised). Audit events are append-only and
 * keep the actor email as a security record (DECISIONS #46).
 */
export async function deleteUserAccount(userId: string): Promise<{ files: number }> {
  let files = 0;
  if (isStorageConfigured()) {
    try {
      files = await deletePrefix(`${userId}/`);
    } catch (error) {
      logger.error({ err: error }, "account deletion: storage cleanup failed");
      throw new AccountActionError("Your files could not be deleted right now, so nothing was deleted. Please try again later.");
    }
  }
  await db.delete(users).where(eq(users.id, userId));
  return { files };
}

/** Every other record the user owns, for "Export my data" (SPEC §O.3). Storage keys and secrets are left out. */
async function ownedRecords(userId: string) {
  const s = await import("@/lib/db/schema");
  const { eq: e, inArray: inA } = await import("drizzle-orm");
  const [saved, personal, outreachRows, drafts, projects, links, cvLines, versions, stmts, threads, ledger, payments, plansHeld] = await Promise.all([
    db.select().from(s.savedOpportunities).where(e(s.savedOpportunities.userId, userId)),
    db.select().from(s.personalDeadlines).where(e(s.personalDeadlines.userId, userId)),
    db.select().from(s.outreach).where(e(s.outreach.userId, userId)),
    db.select().from(s.emailDrafts).where(e(s.emailDrafts.userId, userId)),
    db.select().from(s.projects).where(e(s.projects.userId, userId)),
    db.select().from(s.entityLinks).where(e(s.entityLinks.userId, userId)),
    db.select({ id: s.cvs.id, name: s.cvs.name, isBase: s.cvs.isBase, createdAt: s.cvs.createdAt }).from(s.cvs).where(e(s.cvs.userId, userId)),
    db.select({ id: s.cvVersions.id, cvId: s.cvVersions.cvId, number: s.cvVersions.number, name: s.cvVersions.name, origin: s.cvVersions.origin, source: s.cvVersions.source, compileStatus: s.cvVersions.compileStatus, pages: s.cvVersions.pages, createdAt: s.cvVersions.createdAt }).from(s.cvVersions).where(e(s.cvVersions.userId, userId)),
    db.select().from(s.statements).where(e(s.statements.userId, userId)),
    db.select().from(s.chatThreads).where(e(s.chatThreads.userId, userId)),
    db.select().from(s.creditLedger).where(e(s.creditLedger.userId, userId)),
    db.select({ id: s.paymentRequests.id, reference: s.paymentRequests.reference, status: s.paymentRequests.status, amountExpected: s.paymentRequests.amountExpected, currency: s.paymentRequests.currency, amountPaid: s.paymentRequests.amountPaid, transactionId: s.paymentRequests.transactionId, paidOn: s.paymentRequests.paidOn, createdAt: s.paymentRequests.createdAt }).from(s.paymentRequests).where(e(s.paymentRequests.userId, userId)),
    db.select().from(s.userPlans).where(e(s.userPlans.userId, userId)),
  ]);
  const outreachIds = outreachRows.map((o) => o.id);
  const stmtIds = stmts.map((x) => x.id);
  const threadIds = threads.map((t) => t.id);
  const [events, stmtVersions, messages, ownProfessors, ownOpportunities] = await Promise.all([
    outreachIds.length ? db.select().from(s.outreachEvents).where(inA(s.outreachEvents.outreachId, outreachIds)) : Promise.resolve([]),
    stmtIds.length ? db.select().from(s.statementVersions).where(inA(s.statementVersions.statementId, stmtIds)) : Promise.resolve([]),
    threadIds.length ? db.select().from(s.chatMessages).where(inA(s.chatMessages.threadId, threadIds)) : Promise.resolve([]),
    db.select().from(s.professors).where(e(s.professors.createdBy, userId)),
    db.select().from(s.opportunities).where(e(s.opportunities.createdBy, userId)),
  ]);
  return {
    savedOpportunities: saved,
    personalDeadlines: personal,
    addedOpportunities: ownOpportunities,
    addedProfessors: ownProfessors,
    outreach: outreachRows.map((o) => ({ ...o, events: events.filter((ev) => ev.outreachId === o.id) })),
    emailDrafts: drafts,
    projects,
    links,
    cvs: cvLines.map((c) => ({ ...c, versions: versions.filter((v) => v.cvId === c.id) })),
    statements: stmts.map((x) => ({ ...x, versions: stmtVersions.filter((v) => v.statementId === x.id) })),
    chats: threads.map((t) => ({ ...t, messages: messages.filter((m) => m.threadId === t.id) })),
    creditLedger: ledger,
    payments,
    plans: plansHeld,
  };
}
