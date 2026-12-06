/** Professor and outreach constants (SPEC §G). Dependency-free: safe in client components. */

export const PROFESSOR_TITLES = ["assistant", "associate", "full", "chair", "lecturer", "emeritus", "researcher", "other", "unknown"] as const;
export type ProfessorTitle = (typeof PROFESSOR_TITLES)[number];
export const PROFESSOR_TITLE_LABELS: Record<ProfessorTitle, string> = {
  assistant: "Assistant professor",
  associate: "Associate professor",
  full: "Professor",
  chair: "Research chair",
  lecturer: "Lecturer",
  emeritus: "Professor emeritus",
  researcher: "Researcher",
  other: "Other",
  unknown: "Title not stated",
};

export const ACTIVITY_LEVELS = ["active", "low", "none", "unknown"] as const;
export type ActivityLevel = (typeof ACTIVITY_LEVELS)[number];
export const ACTIVITY_LABELS: Record<ActivityLevel, string> = {
  active: "Active (3+ papers in 3 years)",
  low: "Low activity",
  none: "No papers in 3 years",
  unknown: "Activity unknown",
};

export const EMAIL_STATES = ["verified", "unverified", "outdated"] as const;
export type EmailState = (typeof EMAIL_STATES)[number];
export const EMAIL_STATE_LABELS: Record<EmailState, string> = {
  verified: "Verified on an official page",
  unverified: "Unverified",
  outdated: "Outdated",
};

export const PROFESSOR_VERIFICATION = ["verified", "unverified", "needs_review"] as const;
export type ProfessorVerification = (typeof PROFESSOR_VERIFICATION)[number];

export const PRIORITY_GRADES = ["A", "B", "C"] as const;
export type PriorityGrade = (typeof PRIORITY_GRADES)[number];

// --- Outreach (SPEC §G.4) ------------------------------------------------------------------------

export const OUTREACH_STATUSES = [
  "to_contact",
  "drafting",
  "contacted",
  "follow_up_due",
  "replied",
  "meeting_offered",
  "positive",
  "on_hold",
  "declined",
  "no_response",
  "bounced",
  "not_a_fit",
  "archived",
] as const;
export type OutreachStatus = (typeof OUTREACH_STATUSES)[number];
export const OUTREACH_STATUS_LABELS: Record<OutreachStatus, string> = {
  to_contact: "To contact",
  drafting: "Drafting",
  contacted: "Contacted",
  follow_up_due: "Follow-up due",
  replied: "Replied",
  meeting_offered: "Meeting offered",
  positive: "Positive",
  on_hold: "On hold",
  declined: "Declined",
  no_response: "No response",
  bounced: "Bounced",
  not_a_fit: "Not a fit",
  archived: "Archived",
};

export const OUTREACH_TABS = ["to_contact", "contacted", "replied", "closed"] as const;
export type OutreachTab = (typeof OUTREACH_TABS)[number];
export const OUTREACH_TAB_LABELS: Record<OutreachTab, string> = {
  to_contact: "To contact",
  contacted: "Contacted",
  replied: "Replied",
  closed: "Closed",
};
export const TAB_STATUSES: Record<OutreachTab, readonly OutreachStatus[]> = {
  to_contact: ["to_contact", "drafting"],
  contacted: ["contacted", "follow_up_due"],
  replied: ["replied", "meeting_offered", "positive", "on_hold"],
  closed: ["declined", "no_response", "bounced", "not_a_fit", "archived"],
};
export function tabOf(status: OutreachStatus): OutreachTab {
  return (Object.keys(TAB_STATUSES) as OutreachTab[]).find((t) => TAB_STATUSES[t].includes(status)) ?? "to_contact";
}
/** Statuses that mean the user has already written to the professor. */
export const CONTACTED_STATUSES: readonly OutreachStatus[] = [
  "contacted",
  "follow_up_due",
  "replied",
  "meeting_offered",
  "positive",
  "on_hold",
  "declined",
  "no_response",
  "bounced",
];

export const OUTREACH_EVENT_KINDS = ["status", "sent", "reply", "note", "bounce", "draft"] as const;
export type OutreachEventKind = (typeof OUTREACH_EVENT_KINDS)[number];

export const FOLLOW_UP_DAYS_DEFAULT = 14;
/** SPEC §G.4: after 3 unanswered emails, the last over 30 days ago, suggest no_response. */
export const NO_RESPONSE_AFTER_EMAILS = 3;
export const NO_RESPONSE_AFTER_DAYS = 30;

// --- Email drafting (SPEC §G.6) ---------------------------------------------------------------------

export const DRAFT_PURPOSES = ["first_contact", "follow_up", "thank_you", "meeting_request", "reply"] as const;
export type DraftPurpose = (typeof DRAFT_PURPOSES)[number];
export const DRAFT_PURPOSE_LABELS: Record<DraftPurpose, string> = {
  first_contact: "First contact",
  follow_up: "Follow-up",
  thank_you: "Thank you",
  meeting_request: "Meeting request",
  reply: "Reply to their response",
};
export const DRAFT_LENGTHS = ["short", "standard"] as const;
export type DraftLength = (typeof DRAFT_LENGTHS)[number];
export const DRAFT_LENGTH_WORDS: Record<DraftLength, number> = { short: 150, standard: 250 };
export const DRAFT_REWRITES = ["regenerate", "shorter", "formal", "translate"] as const;
export type DraftRewrite = (typeof DRAFT_REWRITES)[number];

/** Words that often trip spam filters in cold academic email. A hint, not a rule. */
export const SPAM_WORDS = [
  "urgent",
  "guaranteed",
  "free",
  "act now",
  "100%",
  "dear sir/madam",
  "to whom it may concern",
  "click here",
  "limited time",
  "winner",
  "!!!",
];

// --- Discovery (BP §6A) -------------------------------------------------------------------------------

export const PROF_SKIP_REASONS = [
  "duplicate",
  "already_contacted",
  "unverifiable",
  "moved_unverifiable",
  "inactive",
  "dismissed",
  "aggregator",
  "fetch_failed",
  "blocked",
  "not_relevant",
  "no_evidence",
] as const;
export type ProfSkipReason = (typeof PROF_SKIP_REASONS)[number];
export const PROF_SKIP_LABELS: Record<ProfSkipReason, string> = {
  duplicate: "Duplicate",
  already_contacted: "Already contacted",
  unverifiable: "No verified current affiliation",
  moved_unverifiable: "Moved; new affiliation not confirmed",
  inactive: "No recent activity or retired",
  dismissed: "You dismissed it before",
  aggregator: "Listing site, not an official page",
  fetch_failed: "Page could not be read",
  blocked: "Blocked (robots.txt or unsafe address)",
  not_relevant: "No professors on the page",
  no_evidence: "Facts not found on the page",
};

export const PROF_REPORT_REASONS = ["moved", "wrong_email", "retired", "wrong_info", "broken_link", "duplicate", "other"] as const;
export type ProfReportReason = (typeof PROF_REPORT_REASONS)[number];
export const PROF_REPORT_REASON_LABELS: Record<ProfReportReason, string> = {
  moved: "Moved to another university",
  wrong_email: "Email is wrong or bounces",
  retired: "Retired or no longer supervising",
  wrong_info: "Other information is wrong",
  broken_link: "Link is broken",
  duplicate: "Duplicate of another professor",
  other: "Something else",
};
