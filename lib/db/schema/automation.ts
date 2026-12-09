import { date, index, integer, jsonb, numeric, pgTable, smallint, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { users } from "./auth";

/** One reminder per item per offset, ever (SPEC §N.2: idempotent). */
export const reminderSends = pgTable(
  "reminder_sends",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** The deadline key from listDeadlines, e.g. "opportunity:<id>" or "follow_up:<id>". */
    itemKey: text("item_key").notNull(),
    offsetDays: smallint("offset_days").notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("reminder_sends_uq").on(t.userId, t.itemKey, t.offsetDays)],
);

/** Auto-recommendation slots (SPEC §N.4): one per user, date and slot. */
export const autoRecRuns = pgTable(
  "auto_rec_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    slot: text("slot", { enum: ["morning", "evening"] }).notNull(),
    kind: text("kind", { enum: ["opportunities", "professors"] }),
    runId: uuid("run_id"),
    status: text("status", { enum: ["started", "skipped", "failed"] }).notNull(),
    note: text("note"),
    credits: numeric("credits", { precision: 12, scale: 2, mode: "number" }).notNull().default(0),
    newResults: integer("new_results"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("auto_rec_runs_slot_uq").on(t.userId, t.day, t.slot), index("auto_rec_runs_user_idx").on(t.userId, t.createdAt)],
);

/** "Export my data" ZIPs (SPEC §O.3): built in the background, downloadable for 24 hours. */
export const dataExports = pgTable(
  "data_exports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: text("status", { enum: ["queued", "building", "ready", "failed"] }).notNull().default("queued"),
    storageKey: text("storage_key"),
    sizeBytes: integer("size_bytes"),
    error: text("error"),
    meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("data_exports_user_idx").on(t.userId, t.createdAt)],
);
