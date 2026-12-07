import { boolean, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { users } from "./auth";
import { DOC_CATEGORIES, DOC_KINDS, DOC_STATUSES } from "@/lib/documents/constants";

/** A document in the user's library (SPEC §J). Files live in object storage under `${userId}/documents/`. */
export const documents = pgTable(
  "documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    category: text("category", { enum: DOC_CATEGORIES }).notNull(),
    customLabel: text("custom_label"),
    notes: text("notes"),
    kind: text("kind", { enum: DOC_KINDS }).notNull(),
    mimeType: text("mime_type").notNull(),
    /** Current file version. */
    fileVersion: integer("file_version").notNull().default(1),
    storageKey: text("storage_key").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    pages: integer("pages"),
    status: text("status", { enum: DOC_STATUSES }).notNull().default("queued"),
    statusReason: text("status_reason"),
    /** The user chose not to extract text (e.g. a passport). */
    skipExtraction: boolean("skip_extraction").notNull().default(false),
    isDefaultCv: boolean("is_default_cv").notNull().default(false),
    /** Current extracted text (the latest text version), for search and chat. */
    text: text("text"),
    textVersion: integer("text_version").notNull().default(0),
    textSource: text("text_source", { enum: ["extracted", "ocr", "edited"] }),
    heartbeatAt: timestamp("heartbeat_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("documents_user_idx").on(t.userId, t.createdAt),
    uniqueIndex("documents_default_cv_uq").on(t.userId).where(sql`${t.isDefaultCv}`),
  ],
);

/** Every uploaded file version; replacing a file keeps the old one (SPEC §J.3). */
export const documentFiles = pgTable(
  "document_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    storageKey: text("storage_key").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    sha256: text("sha256").notNull(),
    originalName: text("original_name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("document_files_version_uq").on(t.documentId, t.version)],
);

/** Every text version: extraction, OCR and the user's edits (SPEC §J.2, §J.3). */
export const documentTexts = pgTable(
  "document_texts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    source: text("source", { enum: ["extracted", "ocr", "edited"] }).notNull(),
    text: text("text").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("document_texts_version_uq").on(t.documentId, t.version)],
);

/** Custom labels for the "Other" category, offered again later. */
export const documentLabels = pgTable(
  "document_labels",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("document_labels_uq").on(t.userId, sql`lower(${t.label})`)],
);
