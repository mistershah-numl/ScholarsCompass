/** Dependency-free opportunity enums and labels (SPEC §F), shared by schema, server and client. */

export const OPPORTUNITY_TYPES = [
  "program",
  "scholarship",
  "funded_position",
  "fellowship",
  "research_internship",
  "summer_school",
  "exchange",
  "other",
] as const;
export type OpportunityType = (typeof OPPORTUNITY_TYPES)[number];
export const OPPORTUNITY_TYPE_LABELS: Record<OpportunityType, string> = {
  program: "Degree program",
  scholarship: "Scholarship",
  funded_position: "Funded position",
  fellowship: "Fellowship",
  research_internship: "Research internship",
  summer_school: "Summer school",
  exchange: "Exchange",
  other: "Other",
};

export const OPP_DEGREE_LEVELS = ["bachelor", "master", "phd", "postdoc", "any"] as const;
export type OppDegreeLevel = (typeof OPP_DEGREE_LEVELS)[number];
export const OPP_DEGREE_LEVEL_LABELS: Record<OppDegreeLevel, string> = {
  bachelor: "Bachelor's",
  master: "Master's",
  phd: "PhD",
  postdoc: "Postdoc",
  any: "Any level",
};

export const FUNDING_TYPES = ["full", "partial", "none", "unknown"] as const;
export type FundingType = (typeof FUNDING_TYPES)[number];
export const FUNDING_TYPE_LABELS: Record<FundingType, string> = {
  full: "Fully funded",
  partial: "Partly funded",
  none: "Not funded",
  unknown: "Funding not stated",
};

export const MONEY_PERIODS = ["year", "month", "total", "term"] as const;
export type MoneyPeriod = (typeof MONEY_PERIODS)[number];

export const THESIS_MODES = ["thesis", "course", "either", "unknown"] as const;
export type ThesisMode = (typeof THESIS_MODES)[number];

export const ELIGIBILITY_SCOPES = ["any", "list", "domestic", "unknown"] as const;
export type EligibilityScope = (typeof ELIGIBILITY_SCOPES)[number];

export const APPLICATION_ROUTES = ["portal", "email", "contact_supervisor", "nomination", "unknown"] as const;
export type ApplicationRoute = (typeof APPLICATION_ROUTES)[number];
export const APPLICATION_ROUTE_LABELS: Record<ApplicationRoute, string> = {
  portal: "Online portal",
  email: "Email the program",
  contact_supervisor: "Contact a supervisor first",
  nomination: "By nomination",
  unknown: "Not stated",
};

export const LINK_STATUSES = ["unchecked", "valid", "redirected", "changed", "broken", "blocked"] as const;
export type LinkStatus = (typeof LINK_STATUSES)[number];
export const LINK_STATUS_LABELS: Record<LinkStatus, string> = {
  unchecked: "Not checked yet",
  valid: "Link works",
  redirected: "Link moved (works at its new address)",
  changed: "Page changed, needs review",
  broken: "Link broken",
  blocked: "Site blocks automated checks",
};

export const VERIFICATION_STATUSES = ["verified", "needs_review", "stale", "closed", "unverified"] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];
export const VERIFICATION_LABELS: Record<VerificationStatus, string> = {
  verified: "Verified",
  needs_review: "Needs review",
  stale: "Stale",
  closed: "Closed",
  unverified: "Unverified",
};

export const CREATED_VIA = ["discovery", "user", "admin", "recommendation", "import"] as const;
export type CreatedVia = (typeof CREATED_VIA)[number];

export const VISIBILITIES = ["catalog", "private"] as const;
export type Visibility = (typeof VISIBILITIES)[number];

/** SPEC §F.3. */
export const OPEN_STATES = ["open", "closing_soon", "upcoming", "closed", "unknown"] as const;
export type OpenState = (typeof OPEN_STATES)[number];
export const OPEN_STATE_LABELS: Record<OpenState, string> = {
  open: "Open",
  closing_soon: "Closing soon",
  upcoming: "Opens later",
  closed: "Closed",
  unknown: "Dates unknown",
};
export const CLOSING_SOON_DAYS_DEFAULT = 14;

/** Application tracking (SPEC §F.8). */
export const APPLICATION_STATUSES = [
  "saved",
  "preparing",
  "applied",
  "interview",
  "offer",
  "accepted",
  "rejected",
  "withdrawn",
  "not_eligible",
  "missed_deadline",
] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];
export const CLOSED_STATUSES = ["accepted", "rejected", "withdrawn", "not_eligible", "missed_deadline"] as const satisfies readonly ApplicationStatus[];
export type ClosedStatus = (typeof CLOSED_STATUSES)[number];
export const APPLICATION_STATUS_LABELS: Record<ApplicationStatus, string> = {
  saved: "Saved",
  preparing: "Preparing",
  applied: "Applied",
  interview: "Interview",
  offer: "Offer",
  accepted: "Accepted",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
  not_eligible: "Not eligible",
  missed_deadline: "Missed the deadline",
};

export const BOARD_COLUMNS = ["saved", "preparing", "applied", "interview", "offer", "closed"] as const;
export type BoardColumn = (typeof BOARD_COLUMNS)[number];
export const BOARD_COLUMN_LABELS: Record<BoardColumn, string> = {
  saved: "Saved",
  preparing: "Preparing",
  applied: "Applied",
  interview: "Interview",
  offer: "Offer",
  closed: "Closed",
};
export function columnOf(status: ApplicationStatus): BoardColumn {
  return (CLOSED_STATUSES as readonly string[]).includes(status) ? "closed" : (status as BoardColumn);
}

export const PRIORITIES = ["low", "normal", "high"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const INTERVIEW_MODES = ["online", "in_person"] as const;

export const REPORT_KINDS = ["problem", "edit", "catalog"] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];
export const PROBLEM_REASONS = ["wrong_deadline", "closed", "broken_link", "duplicate", "other"] as const;
export type ProblemReason = (typeof PROBLEM_REASONS)[number];
export const PROBLEM_REASON_LABELS: Record<ProblemReason, string> = {
  wrong_deadline: "Wrong deadline",
  closed: "It's closed",
  broken_link: "Broken link",
  duplicate: "Duplicate",
  other: "Something else",
};
export const REPORT_STATUSES = ["open", "resolved", "dismissed"] as const;

export const DISMISS_REASONS = ["not_interested", "not_eligible", "already_applied", "wrong_field"] as const;
export type DismissReason = (typeof DISMISS_REASONS)[number];
export const DISMISS_REASON_LABELS: Record<DismissReason, string> = {
  not_interested: "Not interested",
  not_eligible: "Not eligible",
  already_applied: "Already applied",
  wrong_field: "Wrong field",
};

/** Discovery runs (BP §6A). */
export const RUN_KINDS = ["opportunities", "professors"] as const;
export type RunKind = (typeof RUN_KINDS)[number];
export const RUN_MODES = ["quick", "deep"] as const;
export type RunMode = (typeof RUN_MODES)[number];
export const RUN_STATUSES = ["queued", "running", "cancelling", "done", "failed", "cancelled"] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];
export const ACTIVE_RUN_STATUSES = ["queued", "running", "cancelling"] as const satisfies readonly RunStatus[];

export const SKIP_REASONS = ["duplicate", "aggregator", "closed", "no_dates", "no_evidence", "dismissed", "fetch_failed", "blocked", "not_relevant"] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];
export const SKIP_REASON_LABELS: Record<SkipReason, string> = {
  duplicate: "Duplicate",
  aggregator: "Listing site, not an official page",
  closed: "Closed",
  no_dates: "No dates found",
  no_evidence: "Facts not found on the page",
  dismissed: "You dismissed it before",
  fetch_failed: "Page could not be read",
  blocked: "Site blocks automated reading",
  not_relevant: "No opportunity on the page",
};

/** Personal deadlines and the deadlines page (SPEC §N.1). */
export const DEADLINE_KINDS = ["opportunity", "personal", "interview"] as const;
export type DeadlineKind = (typeof DEADLINE_KINDS)[number];

export const DEFAULT_CHECKLIST = ["CV", "Transcripts", "Statement of purpose", "Reference letters", "Language test results", "Application form"];
