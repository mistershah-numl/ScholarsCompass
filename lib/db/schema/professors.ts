import { sql } from "drizzle-orm";
import { boolean, check, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { users } from "./auth";
import { opportunities, universities, type EvidenceSource } from "./opportunities";
import { CREATED_VIA, LINK_STATUSES, REPORT_KINDS, REPORT_STATUSES, VISIBILITIES } from "@/lib/opportunities/constants";
import {
  ACTIVITY_LEVELS,
  DRAFT_LENGTHS,
  DRAFT_PURPOSES,
  EMAIL_STATES,
  OUTREACH_EVENT_KINDS,
  OUTREACH_STATUSES,
  PRIORITY_GRADES,
  PROFESSOR_TITLES,
  PROFESSOR_VERIFICATION,
} from "@/lib/professors/constants";

/** A past affiliation, kept when a professor moves (SPEC §G.1 "moved from X" history). */
export type AffiliationRecord = { university: string; country: string | null; until: string | null; source: string | null; recordedAt: string };
export type RecruitingSignal = { quote: string; url: string; checkedAt: string };

/** Professors (SPEC §G.1). Shared catalog or private (added by hand). */
export const professors = pgTable(
  "professors",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    fullName: text("full_name").notNull(),
    nameVariants: text("name_variants").array().notNull().default([]),
    title: text("title", { enum: PROFESSOR_TITLES }).notNull().default("unknown"),
    department: text("department"),
    lab: text("lab"),
    labUrl: text("lab_url"),
    universityId: uuid("university_id").references(() => universities.id, { onDelete: "set null" }),
    university: text("university").notNull(),
    country: text("country"),
    city: text("city"),
    profileUrl: text("profile_url").notNull(),
    urlKey: text("url_key").notNull(),
    phone: text("phone"),
    // Research
    researchAreas: text("research_areas").array().notNull().default([]),
    researchSummary: text("research_summary"),
    activityLevel: text("activity_level", { enum: ACTIVITY_LEVELS }).notNull().default("unknown"),
    recentPaperCount: integer("recent_paper_count"),
    emeritus: boolean("emeritus").notNull().default(false),
    // Recruiting
    recruiting: jsonb("recruiting").$type<RecruitingSignal | null>(),
    supervisionLanguages: text("supervision_languages").array().notNull().default([]),
    applicationInstructions: text("application_instructions"),
    /** The official page asks not to be emailed (SPEC §G.6 step 2). */
    doNotEmail: boolean("do_not_email").notNull().default(false),
    // Affiliation history
    movedFrom: text("moved_from"),
    affiliationHistory: jsonb("affiliation_history").$type<AffiliationRecord[]>().notNull().default([]),
    // Scholarly identifiers
    openalexId: text("openalex_id"),
    orcid: text("orcid"),
    semanticScholarId: text("semantic_scholar_id"),
    dblpPid: text("dblp_pid"),
    // Evidence
    sources: jsonb("sources").$type<EvidenceSource[]>().notNull().default([]),
    linkStatus: text("link_status", { enum: LINK_STATUSES }).notNull().default("unchecked"),
    finalUrl: text("final_url"),
    linkCheckedAt: timestamp("link_checked_at", { withTimezone: true }),
    verificationStatus: text("verification_status", { enum: PROFESSOR_VERIFICATION }).notNull().default("unverified"),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    flagged: boolean("flagged").notNull().default(false),
    // Provenance
    dedupKey: text("dedup_key").notNull(),
    createdVia: text("created_via", { enum: CREATED_VIA }).notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    visibility: text("visibility", { enum: VISIBILITIES }).notNull(),
    mergedInto: uuid("merged_into"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("professors_catalog_dedup_uq").on(t.dedupKey).where(sql`${t.visibility} = 'catalog' and ${t.mergedInto} is null`),
    uniqueIndex("professors_private_dedup_uq").on(t.createdBy, t.dedupKey).where(sql`${t.visibility} = 'private' and ${t.mergedInto} is null`),
    index("professors_url_idx").on(t.urlKey),
    index("professors_country_idx").on(t.country),
    index("professors_name_trgm_idx").using("gin", sql`${t.fullName} gin_trgm_ops`),
    index("professors_university_trgm_idx").using("gin", sql`${t.university} gin_trgm_ops`),
    check("professors_private_owner", sql`${t.visibility} = 'catalog' or ${t.createdBy} is not null or ${t.mergedInto} is not null`),
    check("professors_url_http", sql`${t.profileUrl} ~* '^https?://'`),
  ],
);

/** Emails with their verification state (SPEC §G.1, §G.2). Never guessed. */
export const professorEmails = pgTable(
  "professor_emails",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    professorId: uuid("professor_id")
      .notNull()
      .references(() => professors.id, { onDelete: "cascade" }),
    /** Exactly as written on the source (dots and capitalisation preserved). */
    email: text("email").notNull(),
    state: text("state", { enum: EMAIL_STATES }).notNull(),
    sourceUrl: text("source_url"),
    checkedAt: timestamp("checked_at", { withTimezone: true }),
    /** Set for emails a user typed in for their own outreach. */
    addedBy: uuid("added_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("professor_emails_uq").on(t.professorId, sql`lower(${t.email})`)],
);

/** Recent publications from OpenAlex, Semantic Scholar or DBLP. */
export const publicationsCache = pgTable(
  "publications_cache",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    professorId: uuid("professor_id")
      .notNull()
      .references(() => professors.id, { onDelete: "cascade" }),
    source: text("source").notNull(),
    externalId: text("external_id").notNull(),
    title: text("title").notNull(),
    year: integer("year"),
    venue: text("venue"),
    url: text("url"),
    coauthors: text("coauthors").array().notNull().default([]),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("publications_cache_uq").on(t.professorId, t.source, t.externalId), index("publications_cache_year_idx").on(t.professorId, t.year)],
);

export const professorHistory = pgTable(
  "professor_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    professorId: uuid("professor_id")
      .notNull()
      .references(() => professors.id, { onDelete: "cascade" }),
    field: text("field").notNull(),
    oldValue: jsonb("old_value"),
    newValue: jsonb("new_value"),
    source: text("source"),
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("professor_history_prof_idx").on(t.professorId, t.createdAt)],
);

export const professorReports = pgTable(
  "professor_reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    professorId: uuid("professor_id")
      .notNull()
      .references(() => professors.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    kind: text("kind", { enum: REPORT_KINDS }).notNull(),
    reason: text("reason"),
    field: text("field"),
    value: text("value"),
    sourceUrl: text("source_url"),
    note: text("note"),
    status: text("status", { enum: REPORT_STATUSES }).notNull().default("open"),
    resolvedBy: uuid("resolved_by").references(() => users.id, { onDelete: "set null" }),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("professor_reports_status_idx").on(t.status, t.createdAt)],
);

/** A user's outreach to one professor (SPEC §G.4). Private to the user. */
export const outreach = pgTable(
  "outreach",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    professorId: uuid("professor_id")
      .notNull()
      .references(() => professors.id, { onDelete: "cascade" }),
    status: text("status", { enum: OUTREACH_STATUSES }).notNull().default("to_contact"),
    priority: text("priority", { enum: PRIORITY_GRADES }),
    fitReason: text("fit_reason"),
    followUpAt: timestamp("follow_up_at", { withTimezone: true }),
    lastContactedAt: timestamp("last_contacted_at", { withTimezone: true }),
    nextAction: text("next_action"),
    notes: text("notes"),
    mailboxSource: text("mailbox_source"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("outreach_user_prof_uq").on(t.userId, t.professorId), index("outreach_user_status_idx").on(t.userId, t.status)],
);

/** Outreach timeline: status changes, sent emails, replies, notes, bounces. */
export const outreachEvents = pgTable(
  "outreach_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    outreachId: uuid("outreach_id")
      .notNull()
      .references(() => outreach.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: OUTREACH_EVENT_KINDS }).notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("outreach_events_outreach_idx").on(t.outreachId, t.at)],
);

/** Email drafts (SPEC §G.6). A snapshot is frozen on Mark Sent. */
export const emailDrafts = pgTable(
  "email_drafts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    professorId: uuid("professor_id").references(() => professors.id, { onDelete: "cascade" }),
    opportunityId: uuid("opportunity_id").references(() => opportunities.id, { onDelete: "set null" }),
    purpose: text("purpose", { enum: DRAFT_PURPOSES }).notNull(),
    language: text("language").notNull().default("English"),
    length: text("length", { enum: DRAFT_LENGTHS }).notNull().default("short"),
    toEmail: text("to_email"),
    subject: text("subject").notNull().default(""),
    body: text("body").notNull().default(""),
    points: jsonb("points").$type<string[]>().notNull().default([]),
    attachments: jsonb("attachments").$type<string[]>().notNull().default([]),
    /** Evidence the generator used about the professor (shown beside the draft, not in it). */
    citations: jsonb("citations").$type<{ label: string; url: string }[]>().notNull().default([]),
    version: integer("version").notNull().default(1),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    sentTo: text("sent_to"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("email_drafts_user_prof_idx").on(t.userId, t.professorId, t.createdAt)],
);
