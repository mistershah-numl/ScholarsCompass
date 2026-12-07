import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, numeric, pgTable, smallint, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { users } from "./auth";
import { COMPILE_STATUSES, LATEX_ENGINES, STATEMENT_TYPES, type CvSource, type ReadableError } from "@/lib/cv/constants";
import { LINK_TYPES } from "@/lib/links/constants";

/** The user's research and technical projects (SPEC §K.1). Always private. */
export const projects = pgTable(
  "projects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    role: text("role"),
    organisation: text("organisation"),
    startDate: text("start_date"),
    endDate: text("end_date"),
    ongoing: boolean("ongoing").notNull().default(false),
    summary: text("summary"),
    details: text("details"),
    techTags: text("tech_tags").array().notNull().default(sql`'{}'::text[]`),
    topicTags: text("topic_tags").array().notNull().default(sql`'{}'::text[]`),
    metrics: text("metrics").array().notNull().default(sql`'{}'::text[]`),
    links: jsonb("links").$type<{ label: string; url: string }[]>().notNull().default([]),
    publications: text("publications").array().notNull().default(sql`'{}'::text[]`),
    teamSize: smallint("team_size"),
    /** CV bullets the user accepted. */
    bullets: text("bullets").array().notNull().default(sql`'{}'::text[]`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("projects_user_idx").on(t.userId, t.updatedAt)],
);

/** One link, shown on both sides (SPEC §K.2). Pairs are stored in a fixed order. */
export const entityLinks = pgTable(
  "entity_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    aType: text("a_type", { enum: LINK_TYPES }).notNull(),
    aId: uuid("a_id").notNull(),
    bType: text("b_type", { enum: LINK_TYPES }).notNull(),
    bId: uuid("b_id").notNull(),
    /** Highlight this project when tailoring for the linked target. */
    highlight: boolean("highlight").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("entity_links_pair_uq").on(t.userId, t.aType, t.aId, t.bType, t.bId),
    index("entity_links_a_idx").on(t.userId, t.aType, t.aId),
    index("entity_links_b_idx").on(t.userId, t.bType, t.bId),
  ],
);

/** A CV line: the base CV or a tailored series for a target (SPEC §L.2). */
export const cvs = pgTable(
  "cvs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    isBase: boolean("is_base").notNull().default(false),
    /** Unsaved edits, one draft per CV (SPEC §L.4). */
    draft: jsonb("draft").$type<{ source: CvSource; basedOn: number; savedAt: string } | null>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("cvs_user_idx").on(t.userId), uniqueIndex("cvs_base_uq").on(t.userId).where(sql`${t.isBase}`)],
);

/** An immutable CV version (SPEC §L.4). */
export const cvVersions = pgTable(
  "cv_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cvId: uuid("cv_id")
      .notNull()
      .references(() => cvs.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    name: text("name").notNull(),
    source: jsonb("source").$type<CvSource>().notNull(),
    engine: text("engine", { enum: LATEX_ENGINES }).notNull().default("pdflatex"),
    origin: text("origin", { enum: ["template", "upload", "edit", "tailor", "repair", "shorten"] }).notNull(),
    parentId: uuid("parent_id"),
    targetType: text("target_type", { enum: ["opportunity", "professor"] }),
    targetId: uuid("target_id"),
    compileStatus: text("compile_status", { enum: COMPILE_STATUSES }).notNull().default("pending"),
    compileError: text("compile_error"),
    errors: jsonb("errors").$type<ReadableError[]>().notNull().default([]),
    warnings: jsonb("warnings").$type<string[]>().notNull().default([]),
    log: text("log"),
    pdfKey: text("pdf_key"),
    pdfBytes: integer("pdf_bytes"),
    pages: integer("pages"),
    pageTarget: smallint("page_target"),
    /** Tailoring input snapshot, unsupported claims and repair notes. */
    meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}),
    model: text("model"),
    credits: numeric("credits", { precision: 12, scale: 2, mode: "number" }),
    durationMs: integer("duration_ms"),
    compiledAt: timestamp("compiled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("cv_versions_number_uq").on(t.cvId, t.number), index("cv_versions_user_idx").on(t.userId, t.createdAt)],
);

/** Statements and cover letters (SPEC §L.6). */
export const statements = pgTable(
  "statements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type", { enum: STATEMENT_TYPES }).notNull(),
    title: text("title").notNull(),
    targetType: text("target_type", { enum: ["opportunity", "professor"] }),
    targetId: uuid("target_id"),
    wordLimit: integer("word_limit"),
    prompts: text("prompts"),
    outline: text("outline"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("statements_user_idx").on(t.userId, t.updatedAt)],
);

export const statementVersions = pgTable(
  "statement_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    statementId: uuid("statement_id")
      .notNull()
      .references(() => statements.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    markdown: text("markdown").notNull(),
    origin: text("origin", { enum: ["generated", "edited"] }).notNull(),
    model: text("model"),
    credits: numeric("credits", { precision: 12, scale: 2, mode: "number" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("statement_versions_number_uq").on(t.statementId, t.number)],
);
