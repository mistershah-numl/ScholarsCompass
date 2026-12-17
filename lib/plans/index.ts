import "server-only";
import { and, asc, desc, eq, gt, inArray, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import { adjustCredits, getBalances } from "@/lib/credits";
import { parseCreditSettings } from "@/lib/credits/settings";
import { db, type Database } from "@/lib/db";
import { isUniqueViolation } from "@/lib/db/errors";
import { creditLedger, paymentRequests, plans, receivingAccounts, researchRuns, userPlans, users } from "@/lib/db/schema";
import { notify, notifyAdmins } from "@/lib/notifications";
import { readSettingsFresh } from "@/lib/settings";
import { getObject, putObject, signedGetUrl } from "@/lib/storage";
import { detectImageType } from "@/lib/uploads/image";
import { PROOF_MAX_BYTES, paymentReference, type PaymentStatus } from "./constants";
import { formatMb, uploadCapBytes } from "@/lib/uploads/platform";

/**
 * Plans, manual payments and plan assignment (SPEC §M.2–§M.4). Approval is one
 * transaction and idempotent: the status change is a conditional update, and the
 * ledger refuses a second grant for the same payment and pool.
 */

export class PlanError extends Error {}
export type Plan = typeof plans.$inferSelect;
export type Payment = typeof paymentRequests.$inferSelect;
type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

// --- Catalog -----------------------------------------------------------------------------------

export async function listPlans(opts: { activeOnly?: boolean } = {}) {
  return db
    .select()
    .from(plans)
    .where(opts.activeOnly ? eq(plans.active, true) : undefined)
    .orderBy(asc(plans.sortOrder), asc(plans.priceAmount));
}

export async function getPlan(id: string): Promise<Plan | null> {
  const [row] = await db.select().from(plans).where(eq(plans.id, id)).limit(1);
  return row ?? null;
}

export async function listAccounts(opts: { activeOnly?: boolean } = {}) {
  return db.select().from(receivingAccounts).where(opts.activeOnly ? eq(receivingAccounts.active, true) : undefined).orderBy(asc(receivingAccounts.sortOrder), asc(receivingAccounts.label));
}

// --- The user's plan ------------------------------------------------------------------------------

/** The plan in force now: the latest one that has started, has not ended and has not expired. */
export async function currentPlan(userId: string, now = new Date()) {
  const [row] = await db
    .select({ assignment: userPlans, plan: plans })
    .from(userPlans)
    .innerJoin(plans, eq(plans.id, userPlans.planId))
    .where(and(eq(userPlans.userId, userId), isNull(userPlans.endedAt), lte(userPlans.startsAt, now), or(isNull(userPlans.endsAt), gt(userPlans.endsAt, now))))
    .orderBy(desc(userPlans.startsAt))
    .limit(1);
  return row ?? null;
}

/** Storage quota of the plan in force, in MB (null: use the site default). */
export async function planStorageQuotaMb(userId: string): Promise<number | null> {
  return (await currentPlan(userId))?.plan.storageQuotaMb ?? null;
}

/** Allowances of the plan in force (SPEC §M.2). Without a plan nothing is restricted here; credits still apply. */
export async function planAllowances(userId: string) {
  const p = (await currentPlan(userId))?.plan;
  return { deepDiscovery: p?.deepDiscovery ?? true, autoRecommendations: p?.autoRecommendations ?? true, maxRunsPerDay: p?.maxRunsPerDay ?? null, planName: p?.name ?? null };
}

async function grant(tx: Tx, userId: string, plan: Plan, ref: string, reason: "plan_purchase" | "starter", createdBy: string | null) {
  for (const [pool, amount] of [
    ["general", plan.creditsGeneral],
    ["coach", plan.creditsCoach],
  ] as const) {
    if (amount > 0) await adjustCredits({ userId, pool, delta: amount, reason, ref, note: plan.name, createdBy, meta: { planId: plan.id } }, tx);
  }
}

/** New users get the default plan once, with its starter credits (SPEC §M.2). Safe to call repeatedly. */
export async function ensureDefaultPlan(userId: string): Promise<void> {
  const settings = parseCreditSettings((await readSettingsFresh()).credits);
  if (!settings.defaultPlanId) return;
  const plan = await getPlan(settings.defaultPlanId);
  if (!plan) return;
  const [any] = await db.select({ id: userPlans.id }).from(userPlans).where(eq(userPlans.userId, userId)).limit(1);
  if (any) return;
  const now = new Date();
  try {
    await db.transaction(async (tx) => {
      await tx.insert(userPlans).values({ userId, planId: plan.id, source: "default", startsAt: now, endsAt: plan.durationDays ? new Date(now.getTime() + plan.durationDays * 86_400_000) : null });
      await grant(tx, userId, plan, `default:${userId}`, "starter", null);
    });
  } catch (error) {
    // A concurrent call already granted it (unique ledger index).
    if (!isUniqueViolation(error)) throw error;
  }
}

// --- Payments: the user's side -------------------------------------------------------------------

export async function listMyPayments(userId: string) {
  return db
    .select({ payment: paymentRequests, planName: plans.name })
    .from(paymentRequests)
    .innerJoin(plans, eq(plans.id, paymentRequests.planId))
    .where(eq(paymentRequests.userId, userId))
    .orderBy(desc(paymentRequests.createdAt))
    .limit(100);
}

export async function getMyPayment(userId: string, id: string) {
  const [row] = await db
    .select({ payment: paymentRequests, plan: plans })
    .from(paymentRequests)
    .innerJoin(plans, eq(plans.id, paymentRequests.planId))
    .where(and(eq(paymentRequests.id, id), eq(paymentRequests.userId, userId)))
    .limit(1);
  return row ?? null;
}

/** Step 2: start paying for a plan. Reuses an unsubmitted request so the reference stays the same. */
export async function startPayment(userId: string, planId: string): Promise<Payment> {
  const plan = await getPlan(planId);
  if (!plan || !plan.active) throw new PlanError("This plan is not available.");
  const [draft] = await db.select().from(paymentRequests).where(and(eq(paymentRequests.userId, userId), eq(paymentRequests.planId, planId), eq(paymentRequests.status, "draft"))).limit(1);
  if (draft) return draft;
  for (let i = 0; i < 5; i++) {
    try {
      const [row] = await db.insert(paymentRequests).values({ userId, planId, reference: paymentReference(), amountExpected: plan.priceAmount, currency: plan.currency }).returning();
      return row;
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
    }
  }
  throw new PlanError("Could not create a payment reference. Try again.");
}

function proofType(bytes: Uint8Array): { mime: string; ext: string } | null {
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return { mime: "application/pdf", ext: "pdf" };
  const img = detectImageType(bytes);
  return img ? { mime: img, ext: img === "image/jpeg" ? "jpg" : img.split("/")[1] } : null;
}

export type ProofInput = { amountPaid: number; currencyPaid: string; accountId: string; transactionId: string; paidOn: string; note: string; proof: { bytes: Uint8Array } | null; reply?: string };

/** Step 3: submit (or re-submit after "needs info") the proof (SPEC §M.3). */
export async function submitProof(userId: string, paymentId: string, input: ProofInput): Promise<Payment> {
  const found = await getMyPayment(userId, paymentId);
  if (!found) throw new PlanError("This payment is not available.");
  const p = found.payment;
  if (!["draft", "needs_info"].includes(p.status)) throw new PlanError("This payment was already submitted.");
  const [account] = await db.select().from(receivingAccounts).where(and(eq(receivingAccounts.id, input.accountId), eq(receivingAccounts.active, true))).limit(1);
  if (!account) throw new PlanError("Choose the account you paid.");
  let proofKey = p.proofKey;
  let proofMime = p.proofMime;
  if (input.proof) {
    const cap = uploadCapBytes(PROOF_MAX_BYTES);
    if (input.proof.bytes.byteLength > cap) throw new PlanError(`The proof is larger than ${formatMb(cap)}.`);
    const t = proofType(input.proof.bytes);
    if (!t) throw new PlanError("Upload the proof as an image (PNG, JPG, WEBP) or a PDF.");
    proofKey = `${userId}/payments/${p.id}/proof-${Date.now()}.${t.ext}`;
    proofMime = t.mime;
    await putObject(proofKey, input.proof.bytes, t.mime);
  }
  if (!proofKey) throw new PlanError("Attach a proof of payment.");
  const [row] = await db
    .update(paymentRequests)
    .set({
      amountPaid: input.amountPaid,
      currencyPaid: input.currencyPaid.toUpperCase(),
      accountId: account.id,
      transactionId: input.transactionId.trim(),
      paidOn: input.paidOn,
      note: input.note || null,
      proofKey,
      proofMime,
      userReply: p.status === "needs_info" ? input.reply || null : p.userReply,
      status: "pending",
      submittedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(and(eq(paymentRequests.id, p.id), inArray(paymentRequests.status, ["draft", "needs_info"])))
    .returning();
  if (!row) throw new PlanError("This payment was already submitted.");
  await notifyAdmins({ kind: "payment.submitted", title: `Payment proof submitted: ${found.plan.name}`, body: `${row.reference} · ${row.amountPaid} ${row.currencyPaid}`, link: `/dashboard/admin/payments/${row.id}` });
  return row;
}

export async function proofUrl(paymentId: string, ownerId: string | null): Promise<string | null> {
  const [p] = await db.select().from(paymentRequests).where(ownerId ? and(eq(paymentRequests.id, paymentId), eq(paymentRequests.userId, ownerId)) : eq(paymentRequests.id, paymentId)).limit(1);
  return p?.proofKey ? signedGetUrl(p.proofKey, 300) : null;
}

export async function proofBytes(paymentId: string) {
  const [p] = await db.select().from(paymentRequests).where(eq(paymentRequests.id, paymentId)).limit(1);
  if (!p?.proofKey) return null;
  const obj = await getObject(p.proofKey);
  return obj ? { bytes: obj.body, mime: p.proofMime ?? "application/octet-stream" } : null;
}

// --- Payments: the admin's side ------------------------------------------------------------------

export async function adminPaymentQueue(status: PaymentStatus | "open" | "all" = "open", sort: "oldest" | "newest" = "oldest") {
  const where = status === "all" ? ne(paymentRequests.status, "draft") : status === "open" ? inArray(paymentRequests.status, ["pending", "needs_info"]) : eq(paymentRequests.status, status);
  return db
    .select({ payment: paymentRequests, planName: plans.name, email: users.email, name: users.name })
    .from(paymentRequests)
    .innerJoin(plans, eq(plans.id, paymentRequests.planId))
    .innerJoin(users, eq(users.id, paymentRequests.userId))
    .where(where)
    .orderBy(sort === "oldest" ? asc(paymentRequests.submittedAt) : desc(paymentRequests.submittedAt))
    .limit(300);
}

export async function pendingPaymentCount(): Promise<number> {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(paymentRequests).where(eq(paymentRequests.status, "pending"));
  return Number(r?.n ?? 0);
}

export async function adminGetPayment(id: string) {
  const [row] = await db
    .select({ payment: paymentRequests, plan: plans, email: users.email, name: users.name, account: receivingAccounts })
    .from(paymentRequests)
    .innerJoin(plans, eq(plans.id, paymentRequests.planId))
    .innerJoin(users, eq(users.id, paymentRequests.userId))
    .leftJoin(receivingAccounts, eq(receivingAccounts.id, paymentRequests.accountId))
    .where(eq(paymentRequests.id, id))
    .limit(1);
  if (!row) return null;
  // Duplicate detection (SPEC §M.4): the same transaction ID on another request.
  const duplicates = row.payment.transactionId
    ? await db
        .select({ id: paymentRequests.id, reference: paymentRequests.reference, status: paymentRequests.status, userId: paymentRequests.userId })
        .from(paymentRequests)
        .where(and(sql`lower(${paymentRequests.transactionId}) = ${row.payment.transactionId.toLowerCase()}`, ne(paymentRequests.id, id)))
    : [];
  return { ...row, duplicates };
}

/**
 * Approve (SPEC §M.4): assign the plan, credit each pool, mark approved — in one
 * transaction. Approving twice (or concurrently) never credits twice: only one
 * transaction wins the conditional status update, and the ledger has a unique
 * (payment, pool) grant.
 */
export async function approvePayment(id: string, adminId: string): Promise<{ approved: boolean }> {
  const result = await db.transaction(async (tx) => {
    const [p] = await tx
      .update(paymentRequests)
      .set({ status: "approved", reviewedBy: adminId, reviewedAt: new Date(), approvedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(paymentRequests.id, id), inArray(paymentRequests.status, ["pending", "needs_info"])))
      .returning();
    if (!p) return null;
    const [plan] = await tx.select().from(plans).where(eq(plans.id, p.planId));
    const now = new Date();
    // A new plan starts now; it replaces whatever plan was in force.
    await tx.update(userPlans).set({ endedAt: now }).where(and(eq(userPlans.userId, p.userId), isNull(userPlans.endedAt)));
    await tx.insert(userPlans).values({ userId: p.userId, planId: plan.id, paymentId: p.id, source: "payment", startsAt: now, endsAt: plan.durationDays ? new Date(now.getTime() + plan.durationDays * 86_400_000) : null });
    await grant(tx, p.userId, plan, `payment:${p.id}`, "plan_purchase", adminId);
    return { p, plan };
  });
  if (!result) return { approved: false };
  await notify(result.p.userId, { kind: "payment.approved", title: `Payment approved: ${result.plan.name}`, body: `Reference ${result.p.reference}. Your credits are available now.`, link: "/dashboard/plans" });
  return { approved: true };
}

export async function rejectPayment(id: string, adminId: string, reason: string): Promise<boolean> {
  const [p] = await db
    .update(paymentRequests)
    .set({ status: "rejected", adminMessage: reason, reviewedBy: adminId, reviewedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(paymentRequests.id, id), inArray(paymentRequests.status, ["pending", "needs_info"])))
    .returning();
  if (p) await notify(p.userId, { kind: "payment.rejected", title: `Payment ${p.reference} was rejected`, body: reason, link: `/dashboard/plans/payments/${p.id}` });
  return Boolean(p);
}

export async function requestInfo(id: string, adminId: string, message: string): Promise<boolean> {
  const [p] = await db
    .update(paymentRequests)
    .set({ status: "needs_info", adminMessage: message, reviewedBy: adminId, reviewedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(paymentRequests.id, id), eq(paymentRequests.status, "pending")))
    .returning();
  if (p) await notify(p.userId, { kind: "payment.needs_info", title: `Payment ${p.reference}: more information needed`, body: message, link: `/dashboard/plans/payments/${p.id}` });
  return Boolean(p);
}

/**
 * Reverse an approval (chargeback, fraud; SPEC §M.4): negative ledger entries for
 * what was granted, the plan ends, the user is told. Balances may go negative.
 */
export async function reversePayment(id: string, adminId: string, reason: string): Promise<boolean> {
  const result = await db.transaction(async (tx) => {
    const [p] = await tx
      .update(paymentRequests)
      .set({ status: "reversed", reversedAt: new Date(), reversalReason: reason, updatedAt: new Date() })
      .where(and(eq(paymentRequests.id, id), eq(paymentRequests.status, "approved")))
      .returning();
    if (!p) return null;
    const granted = await tx.select().from(creditLedger).where(and(eq(creditLedger.ref, `payment:${p.id}`), eq(creditLedger.reason, "plan_purchase")));
    for (const g of granted) await adjustCredits({ userId: p.userId, pool: g.pool, delta: -g.delta, reason: "reversal", ref: `payment:${p.id}`, note: reason, createdBy: adminId }, tx);
    await tx.update(userPlans).set({ endedAt: new Date() }).where(and(eq(userPlans.paymentId, p.id), isNull(userPlans.endedAt)));
    return p;
  });
  if (result) await notify(result.userId, { kind: "payment.reversed", title: `Payment ${result.reference} was reversed`, body: reason, link: "/dashboard/plans" });
  return Boolean(result);
}

// --- Expiry (daily job) ----------------------------------------------------------------------------

/**
 * Expiry warnings 7 days and 1 day before, then expiry: the user falls back to the
 * default plan; unused credits expire only if the admin turned that on (SPEC §M.2).
 */
export async function runPlanExpiry(now = new Date()): Promise<{ warned: number; expired: number }> {
  let warned = 0;
  for (const days of [7, 1] as const) {
    const flag = days === 7 ? userPlans.warned7 : userPlans.warned1;
    const due = await db
      .select({ id: userPlans.id, userId: userPlans.userId, endsAt: userPlans.endsAt, name: plans.name })
      .from(userPlans)
      .innerJoin(plans, eq(plans.id, userPlans.planId))
      .where(and(isNull(userPlans.endedAt), eq(flag, false), gt(userPlans.endsAt, now), lte(userPlans.endsAt, new Date(now.getTime() + days * 86_400_000))));
    for (const d of due) {
      await db.update(userPlans).set(days === 7 ? { warned7: true } : { warned1: true }).where(eq(userPlans.id, d.id));
      await notify(d.userId, { kind: "plan.expiring", title: `Your ${d.name} plan ends ${days === 1 ? "tomorrow" : "in 7 days"}`, body: `It ends on ${d.endsAt!.toISOString().slice(0, 10)}.`, link: "/dashboard/plans" });
      warned++;
    }
  }
  const settings = parseCreditSettings((await readSettingsFresh()).credits);
  const expired = await db
    .update(userPlans)
    .set({ endedAt: now })
    .where(and(isNull(userPlans.endedAt), lt(userPlans.endsAt, now)))
    .returning({ userId: userPlans.userId, planId: userPlans.planId, paymentId: userPlans.paymentId });
  for (const e of expired) {
    if (settings.expireUnusedAtPlanEnd) {
      const balances = await getBalances(e.userId);
      for (const pool of ["general", "coach"] as const) {
        if (balances[pool] > 0) await adjustCredits({ userId: e.userId, pool, delta: -balances[pool], reason: "expiry", ref: `plan-end:${e.paymentId ?? e.planId}`, note: "Plan ended" });
      }
    }
    await notify(e.userId, { kind: "plan.expired", title: "Your plan has ended", body: settings.expireUnusedAtPlanEnd ? "Unused credits expired with it." : "Your unused credits carry over.", link: "/dashboard/plans" });
    if (settings.defaultPlanId && settings.defaultPlanId !== e.planId) {
      await db.insert(userPlans).values({ userId: e.userId, planId: settings.defaultPlanId, source: "default", startsAt: now });
    }
  }
  return { warned, expired: expired.length };
}

// --- Admin catalog writes --------------------------------------------------------------------------

export type PlanInput = Omit<typeof plans.$inferInsert, "id" | "createdAt" | "updatedAt">;
export type AccountInput = Omit<typeof receivingAccounts.$inferInsert, "id" | "createdAt" | "qrKey">;

export async function savePlan(id: string | null, input: PlanInput): Promise<string> {
  if (id) {
    await db.update(plans).set({ ...input, updatedAt: new Date() }).where(eq(plans.id, id));
    return id;
  }
  const [row] = await db.insert(plans).values(input).returning({ id: plans.id });
  return row.id;
}

export async function deletePlan(id: string): Promise<"deleted" | "deactivated"> {
  const [used] = await db.select({ id: paymentRequests.id }).from(paymentRequests).where(eq(paymentRequests.planId, id)).limit(1);
  const [assigned] = await db.select({ id: userPlans.id }).from(userPlans).where(eq(userPlans.planId, id)).limit(1);
  if (used || assigned) {
    await db.update(plans).set({ active: false, updatedAt: new Date() }).where(eq(plans.id, id));
    return "deactivated";
  }
  await db.delete(plans).where(eq(plans.id, id));
  return "deleted";
}

export async function saveAccount(id: string | null, input: AccountInput, qr?: Uint8Array | null): Promise<string> {
  let qrKey: string | undefined;
  if (qr) {
    const t = detectImageType(qr);
    if (!t) throw new PlanError("The QR code must be a PNG, JPG or WEBP image.");
    qrKey = `site/payments/qr-${crypto.randomUUID()}.${t === "image/jpeg" ? "jpg" : t.split("/")[1]}`;
    await putObject(qrKey, qr, t);
  }
  if (id) {
    await db.update(receivingAccounts).set({ ...input, ...(qrKey ? { qrKey } : {}) }).where(eq(receivingAccounts.id, id));
    return id;
  }
  const [row] = await db.insert(receivingAccounts).values({ ...input, qrKey: qrKey ?? null }).returning({ id: receivingAccounts.id });
  return row.id;
}

export async function accountQrUrl(id: string): Promise<string | null> {
  const [a] = await db.select({ qrKey: receivingAccounts.qrKey }).from(receivingAccounts).where(eq(receivingAccounts.id, id)).limit(1);
  return a?.qrKey ? signedGetUrl(a.qrKey, 300) : null;
}

export async function deleteAccount(id: string): Promise<void> {
  await db.update(receivingAccounts).set({ active: false }).where(eq(receivingAccounts.id, id));
}

export async function receiptFor(userId: string | null, paymentId: string) {
  const [row] = await db
    .select({ payment: paymentRequests, plan: plans, email: users.email, name: users.name })
    .from(paymentRequests)
    .innerJoin(plans, eq(plans.id, paymentRequests.planId))
    .innerJoin(users, eq(users.id, paymentRequests.userId))
    .where(and(eq(paymentRequests.id, paymentId), eq(paymentRequests.status, "approved"), userId ? eq(paymentRequests.userId, userId) : undefined))
    .limit(1);
  return row ?? null;
}

/** Discovery runs the user started since midnight UTC (plan allowance maxRunsPerDay). */
export async function runsToday(userId: string, now = new Date()): Promise<number> {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(researchRuns).where(and(eq(researchRuns.userId, userId), gt(researchRuns.createdAt, start)));
  return Number(r?.n ?? 0);
}

/** "Change plan" on the admin user page: start a plan now, optionally granting its credits. */
export async function assignPlan(userId: string, planId: string, adminId: string, grantCredits: boolean): Promise<void> {
  const plan = await getPlan(planId);
  if (!plan) throw new PlanError("That plan doesn't exist.");
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.update(userPlans).set({ endedAt: now }).where(and(eq(userPlans.userId, userId), isNull(userPlans.endedAt)));
    const [row] = await tx.insert(userPlans).values({ userId, planId, source: "admin", startsAt: now, endsAt: plan.durationDays ? new Date(now.getTime() + plan.durationDays * 86_400_000) : null }).returning({ id: userPlans.id });
    if (grantCredits) await grant(tx, userId, plan, `admin-plan:${row.id}`, "plan_purchase", adminId);
  });
  await notify(userId, { kind: "plan.assigned", title: `You are now on the ${plan.name} plan`, body: grantCredits ? "Its credits were added." : null, link: "/dashboard/plans" });
}

export async function endPlan(userId: string): Promise<void> {
  await db.update(userPlans).set({ endedAt: new Date() }).where(and(eq(userPlans.userId, userId), isNull(userPlans.endedAt)));
}
