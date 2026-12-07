import { sql } from "drizzle-orm";
import { boolean, date, index, integer, numeric, pgTable, smallint, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { users } from "./auth";
import { PAYMENT_STATUSES } from "@/lib/plans/constants";

/** Admin-defined plans (SPEC §M.2). None are seeded. */
export const plans = pgTable("plans", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  description: text("description"),
  active: boolean("active").notNull().default(true),
  sortOrder: smallint("sort_order").notNull().default(0),
  priceAmount: numeric("price_amount", { precision: 12, scale: 2, mode: "number" }).notNull(),
  currency: text("currency").notNull(),
  /** null = one-time (no expiry). */
  durationDays: integer("duration_days"),
  creditsGeneral: numeric("credits_general", { precision: 12, scale: 2, mode: "number" }).notNull().default(0),
  creditsCoach: numeric("credits_coach", { precision: 12, scale: 2, mode: "number" }).notNull().default(0),
  storageQuotaMb: integer("storage_quota_mb"),
  deepDiscovery: boolean("deep_discovery").notNull().default(true),
  autoRecommendations: boolean("auto_recommendations").notNull().default(true),
  maxRunsPerDay: smallint("max_runs_per_day"),
  recommended: boolean("recommended").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Where users send money (SPEC §M.3, §M.4). */
export const receivingAccounts = pgTable("receiving_accounts", {
  id: uuid("id").primaryKey().defaultRandom(),
  label: text("label").notNull(),
  bankName: text("bank_name"),
  accountTitle: text("account_title"),
  accountNumber: text("account_number"),
  iban: text("iban"),
  wallet: text("wallet"),
  instructions: text("instructions"),
  qrKey: text("qr_key"),
  active: boolean("active").notNull().default(true),
  sortOrder: smallint("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** A manual payment: started (draft), proof submitted (pending), reviewed (SPEC §M.3). */
export const paymentRequests = pgTable(
  "payment_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    planId: uuid("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "restrict" }),
    /** Unique code for the transfer description, e.g. SC-7F3K-92. */
    reference: text("reference").notNull(),
    amountExpected: numeric("amount_expected", { precision: 12, scale: 2, mode: "number" }).notNull(),
    currency: text("currency").notNull(),
    amountPaid: numeric("amount_paid", { precision: 12, scale: 2, mode: "number" }),
    currencyPaid: text("currency_paid"),
    accountId: uuid("account_id").references(() => receivingAccounts.id, { onDelete: "set null" }),
    transactionId: text("transaction_id"),
    paidOn: date("paid_on"),
    proofKey: text("proof_key"),
    proofMime: text("proof_mime"),
    note: text("note"),
    status: text("status", { enum: PAYMENT_STATUSES }).notNull().default("draft"),
    adminMessage: text("admin_message"),
    userReply: text("user_reply"),
    reviewedBy: uuid("reviewed_by").references(() => users.id, { onDelete: "set null" }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    reversedAt: timestamp("reversed_at", { withTimezone: true }),
    reversalReason: text("reversal_reason"),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("payment_requests_reference_uq").on(t.reference),
    index("payment_requests_status_idx").on(t.status, t.submittedAt),
    index("payment_requests_user_idx").on(t.userId, t.createdAt),
    index("payment_requests_txn_idx").on(sql`lower(${t.transactionId})`),
  ],
);

/** A plan assigned to a user, from a payment or the default plan (SPEC §M.2). */
export const userPlans = pgTable(
  "user_plans",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    planId: uuid("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "restrict" }),
    paymentId: uuid("payment_id").references(() => paymentRequests.id, { onDelete: "set null" }),
    source: text("source", { enum: ["payment", "default", "admin"] }).notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull().defaultNow(),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    warned7: boolean("warned_7").notNull().default(false),
    warned1: boolean("warned_1").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("user_plans_user_idx").on(t.userId, t.startsAt), uniqueIndex("user_plans_payment_uq").on(t.paymentId)],
);
