/**
 * Phase 9 exit check: approving twice (even concurrently) never credits twice.
 * Also: reversal, rejection, info requests, IDOR, default plan once, expiry.
 */
import { and, eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { registerUser } from "@/lib/auth/service";
import { balanceMismatches, getBalances } from "@/lib/credits";
import { db } from "@/lib/db";
import { creditLedger, paymentRequests, userPlans } from "@/lib/db/schema";
import { approvePayment, currentPlan, ensureDefaultPlan, getMyPayment, rejectPayment, requestInfo, reversePayment, runPlanExpiry, savePlan, startPayment, submitProof } from "@/lib/plans";
import { readSettingsFresh, updateSettings } from "@/lib/settings";
import { createOwner } from "@/lib/setup";
import { hasTestDb, resetDatabase } from "@/tests/helpers/db";

const PASSWORD = "correct horse battery staple";
const planInput = (over: Record<string, unknown> = {}) => ({ name: "Pro", description: null, active: true, sortOrder: 0, priceAmount: 20, currency: "USD", durationDays: 30, creditsGeneral: 100, creditsCoach: 20, storageQuotaMb: 500, deepDiscovery: true, autoRecommendations: true, maxRunsPerDay: null, recommended: false, ...over });

async function submitted(userId: string, planId: string) {
  const p = await startPayment(userId, planId);
  // Proof upload needs object storage; the queue only cares about the submitted state.
  await db.update(paymentRequests).set({ status: "pending", amountPaid: 20, currencyPaid: "USD", transactionId: `TX-${p.reference}`, paidOn: "2026-12-01", proofKey: "x", submittedAt: new Date() }).where(eq(paymentRequests.id, p.id));
  return p;
}

describe.skipIf(!hasTestDb)("phase 9: plans and payments", () => {
  let owner: string;
  let user: string;
  let other: string;
  let planId: string;
  beforeEach(async () => {
    await resetDatabase();
    owner = await createOwner({ email: "owner@example.com", name: "Owner", password: PASSWORD });
    user = (await registerUser({ email: "u@example.com", name: "U", password: PASSWORD, consumeInvite: false })).id;
    other = (await registerUser({ email: "o@example.com", name: "O", password: PASSWORD, consumeInvite: false })).id;
    planId = await savePlan(null, planInput());
  });

  it("double approval (concurrent) credits exactly once", async () => {
    const p = await submitted(user, planId);
    const results = await Promise.all([approvePayment(p.id, owner), approvePayment(p.id, owner), approvePayment(p.id, owner)]);
    expect(results.filter((r) => r.approved)).toHaveLength(1);
    expect(await getBalances(user)).toEqual({ general: 100, coach: 20 });
    const grants = await db.select().from(creditLedger).where(and(eq(creditLedger.userId, user), eq(creditLedger.reason, "plan_purchase")));
    expect(grants).toHaveLength(2);
    expect((await currentPlan(user))?.plan.id).toBe(planId);
    expect(await db.select().from(userPlans).where(eq(userPlans.userId, user))).toHaveLength(1);
    // Approving again later is a no-op too.
    expect((await approvePayment(p.id, owner)).approved).toBe(false);

    // Reversal takes the credits back (balances may go negative) and ends the plan; only once.
    await db.insert(creditLedger).values({ userId: user, pool: "general", delta: -90, balanceAfter: 10, reason: "ai_action", ref: "spent" });
    await db.execute(sql`update credit_balances set balance = 10 where user_id = ${user} and pool = 'general'`);
    expect(await reversePayment(p.id, owner, "chargeback")).toBe(true);
    expect(await reversePayment(p.id, owner, "chargeback")).toBe(false);
    expect(await getBalances(user)).toEqual({ general: -90, coach: 0 });
    expect(await currentPlan(user)).toBeNull();
    expect(await balanceMismatches()).toEqual([]);
  });

  it("reject and request-info flows, and no access to other users' payments", async () => {
    const p = await submitted(user, planId);
    expect(await getMyPayment(other, p.id)).toBeNull();
    await expect(submitProof(other, p.id, { amountPaid: 1, currencyPaid: "USD", accountId: crypto.randomUUID(), transactionId: "x", paidOn: "2026-12-01", note: "", proof: null })).rejects.toThrow();
    expect(await requestInfo(p.id, owner, "Send a clearer screenshot")).toBe(true);
    expect((await getMyPayment(user, p.id))?.payment.status).toBe("needs_info");
    expect(await rejectPayment(p.id, owner, "Amount not received")).toBe(true);
    expect((await approvePayment(p.id, owner)).approved).toBe(false);
    expect(await getBalances(user)).toEqual({ general: 0, coach: 0 });
    // Starting again reuses nothing from the rejected request.
    const again = await startPayment(user, planId);
    expect(again.reference).not.toBe(p.reference);
    expect(await startPayment(user, planId)).toMatchObject({ id: again.id });
  });

  it("grants the default plan once, and expires plans with the admin's rule", async () => {
    const starter = await savePlan(null, planInput({ name: "Starter", priceAmount: 0, durationDays: null, creditsGeneral: 5, creditsCoach: 1 }));
    const current = (await readSettingsFresh()).credits as Record<string, unknown>;
    await updateSettings({ credits: { ...current, defaultPlanId: starter, expireUnusedAtPlanEnd: true } }, null);
    await Promise.all([ensureDefaultPlan(user), ensureDefaultPlan(user), ensureDefaultPlan(user)]);
    expect(await getBalances(user)).toEqual({ general: 5, coach: 1 });

    const p = await submitted(user, planId);
    await approvePayment(p.id, owner);
    expect(await getBalances(user)).toEqual({ general: 105, coach: 21 });
    const later = new Date(Date.now() + 31 * 86_400_000);
    const r = await runPlanExpiry(later);
    expect(r.expired).toBe(1);
    expect(await getBalances(user)).toEqual({ general: 0, coach: 0 });
    expect((await currentPlan(user, later))?.plan.id).toBe(starter);
  });
});
