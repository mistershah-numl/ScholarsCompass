import { sql } from "drizzle-orm";
import { check, index, jsonb, numeric, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { users } from "./auth";
import { CREDIT_POOLS, LEDGER_REASONS } from "@/lib/credits/constants";

/** Cached balance per user and pool, updated in the same transaction as each ledger entry (SPEC §M.5). */
export const creditBalances = pgTable(
  "credit_balances",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    pool: text("pool", { enum: CREDIT_POOLS }).notNull(),
    balance: numeric("balance", { precision: 12, scale: 2, mode: "number" }).notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.pool] })],
);

/** Append-only credit ledger (BP §7 credit_ledger). The balance is derived from it. */
export const creditLedger = pgTable(
  "credit_ledger",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    pool: text("pool", { enum: CREDIT_POOLS }).notNull(),
    delta: numeric("delta", { precision: 12, scale: 2, mode: "number" }).notNull(),
    balanceAfter: numeric("balance_after", { precision: 12, scale: 2, mode: "number" }).notNull(),
    reason: text("reason", { enum: LEDGER_REASONS }).notNull(),
    /** What it was for: an action name, a payment reference, a plan id. */
    ref: text("ref"),
    note: text("note"),
    meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("credit_ledger_user_idx").on(t.userId, t.createdAt),
    check("credit_ledger_delta_nonzero", sql`${t.delta} <> 0`),
    // A payment grants (or reverses) credits once per pool, even under concurrent approval (SPEC §M.4).
    uniqueIndex("credit_ledger_grant_once").on(t.ref, t.pool, t.reason).where(sql`${t.reason} in ('plan_purchase', 'reversal', 'starter')`),
  ],
);
