import { boolean, index, jsonb, numeric, pgTable, smallint, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./auth";
import { CHAT_SCOPES, type MessageParts } from "@/lib/chat/constants";

/** A chat thread bound to one entity (or the Coach) and one user (SPEC §H.1, §I). */
export const chatThreads = pgTable(
  "chat_threads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    scope: text("scope", { enum: CHAT_SCOPES }).notNull(),
    /** The opportunity, professor, saved application or project; null for the Coach. */
    entityId: uuid("entity_id"),
    title: text("title").notNull(),
    mode: text("mode"),
    pinned: boolean("pinned").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("chat_threads_user_idx").on(t.userId, t.scope, t.entityId, t.updatedAt)],
);

export const chatMessages = pgTable(
  "chat_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    threadId: uuid("thread_id")
      .notNull()
      .references(() => chatThreads.id, { onDelete: "cascade" }),
    role: text("role", { enum: ["user", "assistant"] }).notNull(),
    content: text("content").notNull(),
    parts: jsonb("parts").$type<MessageParts>().notNull().default({}),
    status: text("status", { enum: ["complete", "stopped", "error"] }).notNull().default("complete"),
    provider: text("provider"),
    model: text("model"),
    keySource: text("key_source"),
    credits: numeric("credits", { precision: 12, scale: 2, mode: "number" }),
    requestId: text("request_id"),
    /** Thumbs up (1) or down (-1), recorded for admins (SPEC §H.4). */
    rating: smallint("rating"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("chat_messages_thread_idx").on(t.threadId, t.createdAt)],
);
