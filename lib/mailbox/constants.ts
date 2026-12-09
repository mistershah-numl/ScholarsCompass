/** Mailbox import constants (BP §6A.3). Dependency-free: safe in client components. */

export const MAIL_PROVIDERS = ["gmail", "outlook"] as const;
export type MailProvider = (typeof MAIL_PROVIDERS)[number];
export const MAIL_PROVIDER_LABELS: Record<MailProvider, string> = { gmail: "Gmail", outlook: "Outlook / Microsoft 365" };

export const CONNECTION_STATUSES = ["active", "error", "revoked"] as const;
export type ConnectionStatus = (typeof CONNECTION_STATUSES)[number];

export const SYNC_STATUSES = ["idle", "queued", "running"] as const;
export type SyncStatus = (typeof SYNC_STATUSES)[number];

/** What the latest inbound mail in a thread says. Values that are outreach statuses map 1:1. */
export const MAIL_OUTCOMES = ["none", "replied", "meeting_offered", "positive", "on_hold", "declined", "bounced", "not_opened"] as const;
export type MailOutcome = (typeof MAIL_OUTCOMES)[number];
export const MAIL_OUTCOME_LABELS: Record<MailOutcome, string> = {
  none: "No response",
  replied: "Replied",
  meeting_offered: "Meeting offered",
  positive: "Positive",
  on_hold: "On hold",
  declined: "Declined",
  bounced: "Bounced",
  not_opened: "Deleted without being read",
};

export const SUGGESTION_STATES = ["none", "pending", "accepted", "dismissed"] as const;
export type SuggestionState = (typeof SUGGESTION_STATES)[number];

/** Follow-up recommendation (BP §6A.3). */
export const FOLLOW_UP_LEVELS = ["high", "maybe", "wait", "no"] as const;
export type FollowUpLevel = (typeof FOLLOW_UP_LEVELS)[number];
export const FOLLOW_UP_LEVEL_LABELS: Record<FollowUpLevel, string> = { high: "HIGH", maybe: "Maybe", wait: "Wait", no: "No" };

/** BP §6A.3 default scan keywords (subject or body). */
export const DEFAULT_SCAN_KEYWORDS = [
  "prospective",
  "MSc",
  "MASc",
  "M.Sc",
  "master",
  "PhD",
  "Ph.D",
  "doctoral",
  "supervision",
  "supervisor",
  "Master by Research",
  "graduate research",
  "graduate student",
  "research assistant",
];
export const DEFAULT_SCAN_MONTHS = 18;
/** Upper bound on sent messages read per sync, to keep each sync bounded. */
export const MAX_SCAN_MESSAGES = 1500;

export type MailScanSettings = {
  keywords: string[];
  /** YYYY-MM-DD; only mail sent on or after this day. */
  since: string;
  /** Extra recipient domains to treat as academic (e.g. a research institute). */
  domains: string[];
};

/** Sealing context of the Microsoft client secret (shared with keys:rotate-master). */
export const MICROSOFT_SECRET_CONTEXT = "microsoft:client_secret";
