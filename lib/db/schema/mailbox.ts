import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { users } from "./auth";
import { outreach, professors } from "./professors";
import type { SealedValue } from "./types";
import {
  CONNECTION_STATUSES,
  FOLLOW_UP_LEVELS,
  MAIL_OUTCOMES,
  MAIL_PROVIDERS,
  SUGGESTION_STATES,
  SYNC_STATUSES,
  type MailScanSettings,
} from "@/lib/mailbox/constants";

/** One stored message of an imported thread. Bodies are plain text, quotes and signatures removed. */
export type MailRecord = {
  id: string;
  direction: "out" | "in";
  at: string;
  from: string;
  to: string[];
  subject: string;
  body: string;
  /** Inbound only: how it was read. */
  kind?: "reply" | "bounce" | "auto_reply" | "not_opened" | "other";
};

/** A connected Gmail or Outlook account (BP §7 mailbox_connections). Tokens are sealed like API keys. */
export const mailboxConnections = pgTable(
  "mailbox_connections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider", { enum: MAIL_PROVIDERS }).notNull(),
    label: text("label").notNull(),
    accountEmail: text("account_email").notNull(),
    tokens: jsonb("tokens").$type<SealedValue>().notNull(),
    scopes: text("scopes").array().notNull().default([]),
    status: text("status", { enum: CONNECTION_STATUSES }).notNull().default("active"),
    lastError: text("last_error"),
    settings: jsonb("settings").$type<MailScanSettings>().notNull(),
    syncStatus: text("sync_status", { enum: SYNC_STATUSES }).notNull().default("idle"),
    syncState: jsonb("sync_state").$type<Record<string, unknown>>().notNull().default({}),
    syncProgress: jsonb("sync_progress").$type<Record<string, unknown>>().notNull().default({}),
    syncHeartbeatAt: timestamp("sync_heartbeat_at", { withTimezone: true }),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    /** The disclosure the user accepted, and whether admin visibility was on at the time. */
    disclosureAcceptedAt: timestamp("disclosure_accepted_at", { withTimezone: true }).notNull(),
    adminVisibleAtConnect: boolean("admin_visible_at_connect").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("mailbox_connections_account_uq").on(t.userId, t.provider, sql`lower(${t.accountEmail})`)],
);

/** One outreach thread found in a connected mailbox (BP §6A.3). Private to its owner. */
export const mailboxThreads = pgTable(
  "mailbox_threads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => mailboxConnections.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    providerThreadId: text("provider_thread_id").notNull(),
    recipientEmail: text("recipient_email").notNull(),
    recipientName: text("recipient_name"),
    recipientDomain: text("recipient_domain").notNull(),
    university: text("university"),
    country: text("country"),
    field: text("field"),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    firstSentAt: timestamp("first_sent_at", { withTimezone: true }).notNull(),
    lastSentAt: timestamp("last_sent_at", { withTimezone: true }).notNull(),
    sentCount: integer("sent_count").notNull(),
    lastInboundAt: timestamp("last_inbound_at", { withTimezone: true }),
    messages: jsonb("messages").$type<MailRecord[]>().notNull().default([]),
    outcome: text("outcome", { enum: MAIL_OUTCOMES }).notNull().default("none"),
    outcomeQuote: text("outcome_quote"),
    outcomeSource: text("outcome_source", { enum: ["rules", "ai"] }),
    /** The outreach status the import suggests; the user confirms or dismisses it (SPEC §G.4). */
    suggestedStatus: text("suggested_status"),
    suggestion: text("suggestion", { enum: SUGGESTION_STATES }).notNull().default("none"),
    /** Which outcome+date the last accepted or dismissed suggestion was for, so it is not asked again. */
    suggestionKey: text("suggestion_key"),
    professorId: uuid("professor_id").references(() => professors.id, { onDelete: "set null" }),
    outreachId: uuid("outreach_id").references(() => outreach.id, { onDelete: "set null" }),
    matchedBy: text("matched_by", { enum: ["email", "name", "manual"] }),
    recommendation: text("recommendation", { enum: FOLLOW_UP_LEVELS }).notNull().default("wait"),
    recommendationReason: text("recommendation_reason").notNull().default(""),
    /** A corrected address proposed after a bounce, copied from an official page. */
    correctedEmail: jsonb("corrected_email").$type<{ email: string; sourceUrl: string } | null>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("mailbox_threads_thread_uq").on(t.connectionId, t.providerThreadId, sql`lower(${t.recipientEmail})`),
    index("mailbox_threads_user_idx").on(t.userId, t.lastSentAt),
    index("mailbox_threads_prof_idx").on(t.professorId),
    index("mailbox_threads_recipient_idx").on(t.userId, sql`lower(${t.recipientEmail})`),
  ],
);
