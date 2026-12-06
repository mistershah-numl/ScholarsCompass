import { sql } from "drizzle-orm";
import { boolean, check, date, index, integer, jsonb, numeric, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { users } from "./auth";
import {
  APPLICATION_ROUTES,
  APPLICATION_STATUSES,
  CREATED_VIA,
  DEADLINE_KINDS,
  ELIGIBILITY_SCOPES,
  FUNDING_TYPES,
  LINK_STATUSES,
  PRIORITIES,
  REPORT_KINDS,
  REPORT_STATUSES,
  RUN_KINDS,
  RUN_MODES,
  RUN_STATUSES,
  THESIS_MODES,
  VERIFICATION_STATUSES,
  VISIBILITIES,
  OPPORTUNITY_TYPES,
} from "@/lib/opportunities/constants";

/** One quoted piece of evidence for a fact (BP §6A.2: facts without a source are not shown). */
export type EvidenceSource = { url: string; quote: string; field: string; checkedAt: string };
export type LanguageRequirement = { test: string; minimum: string };
export type ChecklistItem = { label: string; done: boolean };

/** Universities referenced by opportunities (and professors from Phase 5). Never seeded. */
export const universities = pgTable(
  "universities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    normalizedName: text("normalized_name").notNull(),
    country: text("country"),
    city: text("city"),
    website: text("website"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("universities_name_country_uq").on(t.normalizedName, sql`coalesce(${t.country}, '')`)],
);

/**
 * Opportunities (SPEC §F). One table for programs, scholarships and positions;
 * admin "Programs" and "Scholarships" are filtered views of it.
 */
export const opportunities = pgTable(
  "opportunities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    type: text("type", { enum: OPPORTUNITY_TYPES }).notNull(),
    title: text("title").notNull(),
    universityId: uuid("university_id").references(() => universities.id, { onDelete: "set null" }),
    institution: text("institution"),
    department: text("department"),
    lab: text("lab"),
    provider: text("provider"),
    country: text("country"),
    city: text("city"),
    timezone: text("timezone"),
    description: text("description"),
    // Fit
    degreeLevels: text("degree_levels").array().notNull().default([]),
    topics: text("topics").array().notNull().default([]),
    languages: text("languages").array().notNull().default([]),
    thesisMode: text("thesis_mode", { enum: THESIS_MODES }).notNull().default("unknown"),
    eligibilityScope: text("eligibility_scope", { enum: ELIGIBILITY_SCOPES }).notNull().default("unknown"),
    eligibleCitizenships: text("eligible_citizenships").array().notNull().default([]),
    minGpa: numeric("min_gpa", { precision: 6, scale: 2, mode: "number" }),
    minGpaScale: text("min_gpa_scale"),
    languageRequirements: jsonb("language_requirements").$type<LanguageRequirement[]>().notNull().default([]),
    eligibilityNotes: text("eligibility_notes"),
    // Money
    fundingType: text("funding_type", { enum: FUNDING_TYPES }).notNull().default("unknown"),
    stipendAmount: numeric("stipend_amount", { precision: 14, scale: 2, mode: "number" }),
    stipendCurrency: text("stipend_currency"),
    stipendPeriod: text("stipend_period"),
    tuitionAmount: numeric("tuition_amount", { precision: 14, scale: 2, mode: "number" }),
    tuitionCurrency: text("tuition_currency"),
    tuitionPeriod: text("tuition_period"),
    applicationFee: numeric("application_fee", { precision: 10, scale: 2, mode: "number" }),
    applicationFeeCurrency: text("application_fee_currency"),
    feeWaiver: boolean("fee_waiver"),
    // Dates (deadlines live in opportunity_deadlines)
    opensAt: timestamp("opens_at", { withTimezone: true }),
    rolling: boolean("rolling").notNull().default(false),
    startTerms: text("start_terms").array().notNull().default([]),
    intakeYear: integer("intake_year"),
    // Applying
    applicationRoute: text("application_route", { enum: APPLICATION_ROUTES }).notNull().default("unknown"),
    portalUrl: text("portal_url"),
    contactEmail: text("contact_email"),
    requiredDocuments: text("required_documents").array().notNull().default([]),
    instructions: text("instructions"),
    // Evidence
    officialUrl: text("official_url").notNull(),
    urlKey: text("url_key").notNull(),
    sources: jsonb("sources").$type<EvidenceSource[]>().notNull().default([]),
    linkStatus: text("link_status", { enum: LINK_STATUSES }).notNull().default("unchecked"),
    finalUrl: text("final_url"),
    linkCheckedAt: timestamp("link_checked_at", { withTimezone: true }),
    verificationStatus: text("verification_status", { enum: VERIFICATION_STATUSES }).notNull().default("unverified"),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    flagged: boolean("flagged").notNull().default(false),
    // Provenance
    dedupKey: text("dedup_key").notNull(),
    createdVia: text("created_via", { enum: CREATED_VIA }).notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    visibility: text("visibility", { enum: VISIBILITIES }).notNull(),
    /** Set when an admin merges this record into another one. */
    mergedInto: uuid("merged_into"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // SPEC §F.5: one catalog record per normalised key and per official URL.
    uniqueIndex("opportunities_catalog_dedup_uq").on(t.dedupKey).where(sql`${t.visibility} = 'catalog' and ${t.mergedInto} is null`),
    uniqueIndex("opportunities_catalog_url_uq").on(t.urlKey).where(sql`${t.visibility} = 'catalog' and ${t.mergedInto} is null`),
    uniqueIndex("opportunities_private_dedup_uq").on(t.createdBy, t.dedupKey).where(sql`${t.visibility} = 'private' and ${t.mergedInto} is null`),
    index("opportunities_country_idx").on(t.country),
    index("opportunities_type_idx").on(t.type),
    index("opportunities_title_trgm_idx").using("gin", sql`${t.title} gin_trgm_ops`),
    check("opportunities_private_owner", sql`${t.visibility} = 'catalog' or ${t.createdBy} is not null or ${t.mergedInto} is not null`),
    check("opportunities_url_http", sql`${t.officialUrl} ~* '^https?://'`),
  ],
);

/** One or more deadlines per opportunity, stored as instants (local date + time in the institution's zone). */
export const opportunityDeadlines = pgTable(
  "opportunity_deadlines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    opportunityId: uuid("opportunity_id")
      .notNull()
      .references(() => opportunities.id, { onDelete: "cascade" }),
    label: text("label"),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
    /** The date as written on the page, e.g. "15 January 2027". */
    sourceText: text("source_text"),
  },
  (t) => [index("opportunity_deadlines_opp_idx").on(t.opportunityId, t.dueAt), index("opportunity_deadlines_due_idx").on(t.dueAt)],
);

/** A user's tracking of one opportunity (SPEC §F.7 "My application", §F.8 Kanban). Private to the user. */
export const savedOpportunities = pgTable(
  "saved_opportunities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    opportunityId: uuid("opportunity_id")
      .notNull()
      .references(() => opportunities.id, { onDelete: "cascade" }),
    status: text("status", { enum: APPLICATION_STATUSES }).notNull().default("saved"),
    priority: text("priority", { enum: PRIORITIES }).notNull().default("normal"),
    position: integer("position").notNull().default(0),
    personalDeadline: date("personal_deadline"),
    notes: text("notes"),
    checklist: jsonb("checklist").$type<ChecklistItem[]>().notNull().default([]),
    applicationRef: text("application_ref"),
    submittedAt: date("submitted_at"),
    decisionAt: date("decision_at"),
    outcome: text("outcome"),
    interviewAt: timestamp("interview_at", { withTimezone: true }),
    interviewMode: text("interview_mode"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    /** Set when the "closed while still in Saved/Preparing" notice was sent. */
    closedNoticeAt: timestamp("closed_notice_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("saved_opportunities_user_opp_uq").on(t.userId, t.opportunityId), index("saved_opportunities_user_status_idx").on(t.userId, t.status)],
);

/** History of a user's tracking changes (status moves, edits). */
export const applicationEvents = pgTable(
  "application_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    savedId: uuid("saved_id")
      .notNull()
      .references(() => savedOpportunities.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    fromValue: text("from_value"),
    toValue: text("to_value"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("application_events_saved_idx").on(t.savedId, t.createdAt)],
);

/** Field-level history of catalog records (SPEC §F.7 History). */
export const opportunityHistory = pgTable(
  "opportunity_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    opportunityId: uuid("opportunity_id")
      .notNull()
      .references(() => opportunities.id, { onDelete: "cascade" }),
    field: text("field").notNull(),
    oldValue: jsonb("old_value"),
    newValue: jsonb("new_value"),
    source: text("source"),
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("opportunity_history_opp_idx").on(t.opportunityId, t.createdAt)],
);

/** Admin review queue: problem reports, suggested edits, catalog suggestions (SPEC §F.9). */
export const opportunityReports = pgTable(
  "opportunity_reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    opportunityId: uuid("opportunity_id")
      .notNull()
      .references(() => opportunities.id, { onDelete: "cascade" }),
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
  (t) => [index("opportunity_reports_status_idx").on(t.status, t.createdAt)],
);

/** Results a user dismissed, matched by dedup key so they never come back (SPEC §E.4). */
export const opportunityDismissals = pgTable(
  "opportunity_dismissals",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    dedupKey: text("dedup_key").notNull(),
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.dedupKey] })],
);

/** Discovery runs and their reports (BP §7 research_runs). */
export const researchRuns = pgTable(
  "research_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    kind: text("kind", { enum: RUN_KINDS }).notNull(),
    mode: text("mode", { enum: RUN_MODES }).notNull(),
    status: text("status", { enum: RUN_STATUSES }).notNull().default("queued"),
    hint: text("hint"),
    filters: jsonb("filters").$type<Record<string, unknown>>().notNull().default({}),
    /** Live counters and the step timeline. */
    progress: jsonb("progress").$type<Record<string, unknown>>().notNull().default({}),
    /** Ephemeral recommendations (with citations) until saved. */
    results: jsonb("results").$type<unknown[]>().notNull().default([]),
    report: jsonb("report").$type<Record<string, unknown>>().notNull().default({}),
    /** Working state between resumable job steps (cleared when the run ends). */
    state: jsonb("state").$type<Record<string, unknown>>().notNull().default({}),
    error: text("error"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    /** Updated while the job works; a run silent for 15 minutes is marked failed. */
    heartbeatAt: timestamp("heartbeat_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("research_runs_user_idx").on(t.userId, t.createdAt),
    // SPEC §E.3.7: one active discovery run per user.
    uniqueIndex("research_runs_one_active_uq").on(t.userId).where(sql`${t.status} in ('queued', 'running', 'cancelling')`),
  ],
);

/** Personal deadlines and interview reminders (SPEC §N.1). */
export const personalDeadlines = pgTable(
  "personal_deadlines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: DEADLINE_KINDS }).notNull().default("personal"),
    title: text("title").notNull(),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
    opportunityId: uuid("opportunity_id").references(() => opportunities.id, { onDelete: "cascade" }),
    url: text("url"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("personal_deadlines_user_idx").on(t.userId, t.dueAt)],
);

/** Done / snoozed state of any deadline shown on the deadlines page, keyed by "<kind>:<id>". */
export const deadlineMarks = pgTable(
  "deadline_marks",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    deadlineKey: text("deadline_key").notNull(),
    doneAt: timestamp("done_at", { withTimezone: true }),
    snoozedUntil: timestamp("snoozed_until", { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.userId, t.deadlineKey] })],
);

/** Private calendar feed token (hashed), one per user (SPEC §N.1). */
export const calendarFeeds = pgTable("calendar_feeds", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
