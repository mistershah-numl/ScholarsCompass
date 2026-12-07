import "server-only";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { parseAiSettings } from "@/lib/ai/settings";
import type { KeySource } from "@/lib/ai/constants";
import { db, type Database } from "@/lib/db";
import { creditBalances, creditLedger, userRoles } from "@/lib/db/schema";
import { readSettingsFresh } from "@/lib/settings";
import { CREDIT_POOLS, poolForAction, roundCredits, type CreditAction, type CreditPool, type LedgerReason } from "./constants";
import { parseCreditSettings } from "./settings";

/**
 * Credits (SPEC §M.5): reserve before a paid action, settle or refund after.
 * Balances move only through ledger entries, each written in the same
 * transaction as an atomic conditional update of the cached balance, so two
 * concurrent actions can never spend the same credits.
 */

export class CreditError extends Error {
  constructor(
    message: string,
    readonly pool: CreditPool,
  ) {
    super(message);
    this.name = "CreditError";
  }
}

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

export type Reservation = { userId: string; pool: CreditPool; action: CreditAction; amount: number; ref: string | null };

export async function creditCost(action: CreditAction): Promise<number | null> {
  const s = parseCreditSettings((await readSettingsFresh()).credits);
  return s.costs[action] ?? null;
}

/**
 * Whether this request spends credits: platform-key calls do; own-key calls only
 * when the admin turned the BYOK exemption off; owner and admins never when
 * "Owner and admins bypass limits" is on.
 */
export async function chargeable(userId: string, keySource: KeySource): Promise<boolean> {
  const ai = parseAiSettings((await readSettingsFresh()).ai);
  if (keySource === "user" && ai.byokExemptFromCredits) return false;
  if (ai.elevatedBypassLimits) {
    const [role] = await db.select({ role: userRoles.role }).from(userRoles).where(eq(userRoles.userId, userId)).limit(1);
    if (role) return false;
  }
  return true;
}

async function ensureRow(tx: Tx | typeof db, userId: string, pool: CreditPool) {
  await tx.insert(creditBalances).values({ userId, pool, balance: 0 }).onConflictDoNothing();
}

/** Write one ledger entry and move the cached balance. With `requireFunds`, refuses when the balance can't cover it. */
async function post(
  tx: Tx,
  input: { userId: string; pool: CreditPool; delta: number; reason: LedgerReason; ref?: string | null; note?: string | null; meta?: Record<string, unknown>; createdBy?: string | null },
  requireFunds = false,
): Promise<number | null> {
  const delta = roundCredits(input.delta);
  if (delta === 0) return null;
  await ensureRow(tx, input.userId, input.pool);
  const where = [eq(creditBalances.userId, input.userId), eq(creditBalances.pool, input.pool)];
  if (requireFunds && delta < 0) where.push(gte(creditBalances.balance, -delta));
  const [row] = await tx
    .update(creditBalances)
    .set({ balance: sql`${creditBalances.balance} + ${delta}`, updatedAt: new Date() })
    .where(and(...where))
    .returning({ balance: creditBalances.balance });
  if (!row) return null;
  await tx.insert(creditLedger).values({
    userId: input.userId,
    pool: input.pool,
    delta,
    balanceAfter: Number(row.balance),
    reason: input.reason,
    ref: input.ref ?? null,
    note: input.note ?? null,
    meta: input.meta ?? {},
    createdBy: input.createdBy ?? null,
  });
  return Number(row.balance);
}

export function outOfCreditsMessage(pool: CreditPool): string {
  return pool === "coach"
    ? "You are out of Coach credits. Choose a plan, or add your own API key in Settings."
    : "You are out of credits. Choose a plan, or add your own API key in Settings.";
}

/**
 * Reserve the cost of an action before running it. Returns null when nothing is
 * charged (free action, own key, admin bypass). Throws CreditError when the
 * balance can't cover it.
 */
export async function reserve(userId: string, action: CreditAction, keySource: KeySource, options: { units?: number; ref?: string | null } = {}): Promise<Reservation | null> {
  const unit = await creditCost(action);
  if (unit === null || unit === 0) return null;
  if (!(await chargeable(userId, keySource))) return null;
  const amount = roundCredits(unit * (options.units ?? 1));
  const pool = poolForAction(action);
  const ok = await db.transaction((tx) => post(tx, { userId, pool, delta: -amount, reason: "ai_action", ref: options.ref ?? action, meta: { action } }, true));
  if (ok === null) throw new CreditError(outOfCreditsMessage(pool), pool);
  return { userId, pool, action, amount, ref: options.ref ?? action };
}

/** Settle a reservation at the actual number of units; the difference is refunded. */
export async function settle(r: Reservation | null, actualUnits: number, unitsReserved = 1): Promise<void> {
  if (!r) return;
  const used = roundCredits((r.amount / unitsReserved) * Math.max(0, Math.min(actualUnits, unitsReserved)));
  const back = roundCredits(r.amount - used);
  if (back > 0) await db.transaction((tx) => post(tx, { userId: r.userId, pool: r.pool, delta: back, reason: "refund", ref: r.ref, meta: { action: r.action, partial: used > 0 } }));
}

/** A failed or cancelled action refunds everything (SPEC §M.5.1). */
export async function refund(r: Reservation | null): Promise<void> {
  return settle(r, 0);
}

/** Run `fn` with credits reserved; refunds when it throws. */
export async function withCredits<T>(userId: string, action: CreditAction, keySource: KeySource, fn: () => Promise<T>, options: { units?: number; ref?: string | null } = {}): Promise<T> {
  const r = await reserve(userId, action, keySource, options);
  try {
    return await fn();
  } catch (error) {
    await refund(r);
    throw error;
  }
}

/** Plan grants, admin adjustments, expiry and reversals. May go negative (SPEC §M.4). */
export async function adjustCredits(
  input: { userId: string; pool: CreditPool; delta: number; reason: LedgerReason; ref?: string | null; note?: string | null; createdBy?: string | null; meta?: Record<string, unknown> },
  tx?: Tx,
): Promise<number | null> {
  return tx ? post(tx, input) : db.transaction((t) => post(t, input));
}

export async function getBalances(userId: string): Promise<Record<CreditPool, number>> {
  const rows = await db.select().from(creditBalances).where(eq(creditBalances.userId, userId));
  return Object.fromEntries(CREDIT_POOLS.map((p) => [p, Number(rows.find((r) => r.pool === p)?.balance ?? 0)])) as Record<CreditPool, number>;
}

export async function listLedger(userId: string, limit = 200) {
  return db.select().from(creditLedger).where(eq(creditLedger.userId, userId)).orderBy(desc(creditLedger.createdAt)).limit(limit);
}

/** Reconciliation (SPEC §M.5.2): cached balances that differ from the ledger sum. */
export async function balanceMismatches() {
  const r = await db.execute<{ user_id: string; pool: string; cached: string; ledger: string }>(sql`
    select b.user_id, b.pool, b.balance as cached, coalesce(sum(l.delta), 0) as ledger
    from credit_balances b left join credit_ledger l on l.user_id = b.user_id and l.pool = b.pool
    group by b.user_id, b.pool, b.balance
    having b.balance <> coalesce(sum(l.delta), 0)`);
  return r.rows;
}

/** Refund whatever is still charged under a reference (a failed discovery run). Safe to call twice. */
export async function refundByRef(userId: string, ref: string): Promise<void> {
  const rows = await db
    .select({ pool: creditLedger.pool, net: sql<string>`sum(${creditLedger.delta})` })
    .from(creditLedger)
    .where(and(eq(creditLedger.userId, userId), eq(creditLedger.ref, ref), sql`${creditLedger.reason} in ('ai_action', 'refund')`))
    .groupBy(creditLedger.pool);
  for (const r of rows) {
    const net = Number(r.net);
    if (net < 0) await adjustCredits({ userId, pool: r.pool, delta: -net, reason: "refund", ref, meta: { failed: true } });
  }
}
