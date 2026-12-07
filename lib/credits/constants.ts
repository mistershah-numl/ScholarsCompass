/** Credit pools and billable actions (SPEC §M.1). Dependency-free: safe in client components. */

export const CREDIT_POOLS = ["general", "coach"] as const;
export type CreditPool = (typeof CREDIT_POOLS)[number];
export const CREDIT_POOL_LABELS: Record<CreditPool, string> = { general: "General", coach: "Coach" };

export const CREDIT_ACTIONS = [
  "discovery_quick",
  "discovery_deep",
  "professor_quick",
  "professor_deep",
  "fetch_details",
  "opportunity_chat",
  "professor_chat",
  "workspace_chat",
  "project_chat",
  "email_draft",
  "email_rewrite",
  "cv_tailor",
  "cv_repair",
  "statement",
  "ocr_page",
  "recheck_ai",
  "mail_classify",
  "web_lookup",
  "coach_message",
] as const;
export type CreditAction = (typeof CREDIT_ACTIONS)[number];

export const CREDIT_ACTION_LABELS: Record<CreditAction, string> = {
  discovery_quick: "Opportunity search (quick)",
  discovery_deep: "Opportunity search (deep)",
  professor_quick: "Professor search (quick)",
  professor_deep: "Professor search (deep)",
  fetch_details: "Fetch details",
  opportunity_chat: "Opportunity chat message",
  professor_chat: "Professor chat message",
  workspace_chat: "Application workspace chat message",
  project_chat: "Project chat message",
  email_draft: "Email draft",
  email_rewrite: "Email rewrite",
  cv_tailor: "CV tailoring",
  cv_repair: "CV repair",
  statement: "Statement or cover letter",
  ocr_page: "OCR (per page)",
  recheck_ai: "Re-check with AI",
  mail_classify: "Mailbox reply reading (per reply)",
  web_lookup: "Web lookup in chat",
  coach_message: "Coach message",
};

export function poolForAction(action: CreditAction): CreditPool {
  return action === "coach_message" ? "coach" : "general";
}

export const LEDGER_REASONS = ["plan_purchase", "admin_adjustment", "ai_action", "refund", "expiry", "reversal", "starter"] as const;
export type LedgerReason = (typeof LEDGER_REASONS)[number];
export const LEDGER_REASON_LABELS: Record<LedgerReason, string> = {
  plan_purchase: "Plan purchase",
  admin_adjustment: "Adjustment by an administrator",
  ai_action: "AI action",
  refund: "Refund",
  expiry: "Expiry",
  reversal: "Payment reversed",
  starter: "Starter credits",
};

/** Credits are decimals with up to 2 places (SPEC §M.1). */
export const roundCredits = (n: number) => Math.round(n * 100) / 100;
export const formatCredits = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
