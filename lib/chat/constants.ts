/** Contextual chat and Coach (SPEC §H, §I). Dependency-free: safe in client components. */

export const CHAT_SCOPES = ["opportunity", "professor", "application", "project", "coach"] as const;
export type ChatScope = (typeof CHAT_SCOPES)[number];

export const COACH_MODES = ["general", "strategy", "statement", "interview", "email"] as const;
export type CoachMode = (typeof COACH_MODES)[number];
export const COACH_MODE_LABELS: Record<CoachMode, string> = {
  general: "General advice",
  strategy: "Strategy review",
  statement: "Statement review",
  interview: "Interview practice",
  email: "Email review",
};
export const COACH_MODE_DESCRIPTIONS: Record<CoachMode, string> = {
  general: "Countries, programs and research directions.",
  strategy: "What to prioritise this week, from your saved list and outreach.",
  statement: "Structured feedback on a statement of purpose or research statement.",
  interview: "The Coach plays the interviewer, one question at a time.",
  email: "Feedback on an email before you send it.",
};
export const COACH_SUGGESTIONS: Record<CoachMode, string[]> = {
  general: ["Which countries fit my profile and budget?", "Should I aim for a thesis or course-based master's?", "How do I choose between two research directions?"],
  strategy: ["Look at my saved list and outreach. What should I prioritise this week?", "Which deadlines am I at risk of missing?", "Who should I follow up with?"],
  statement: ["Review my statement of purpose (I'll paste it).", "Is my research statement specific enough?"],
  interview: ["Interview me for a funded MSc position.", "Practise a first call with a professor I emailed."],
  email: ["Review this email to a professor before I send it (I'll paste it)."],
};

export const CHAT_SUGGESTIONS: Record<Exclude<ChatScope, "coach">, string[]> = {
  opportunity: ["Am I eligible for this?", "What documents do I need, and by when?", "Make me a checklist for this application."],
  professor: ["How does my background fit their research?", "What should I mention in a first email?", "Summarise their recent work."],
  application: ["What is still missing in this application?", "How should I tailor my CV for this?"],
  project: ["How do I describe this project on my CV?", "Which opportunities fit this project?"],
};

export type ProposalKind = "update_tracking" | "create_reminder" | "open_composer" | "link_items" | "tailor_cv";
export type ProposalStatus = "pending" | "applied" | "dismissed";
export type Proposal = { id: string; kind: ProposalKind; summary: string; input: Record<string, unknown>; status: ProposalStatus; error?: string };
export type ToolNote = { name: string; label: string; ok: boolean };
export type MessageParts = { tools?: ToolNote[]; proposals?: Proposal[]; citations?: { title: string; url: string }[]; attachments?: { id: string; name: string }[] };

export const TOOL_LABELS: Record<string, string> = {
  read_profile: "Read your profile",
  read_entity: "Read this page",
  search_catalog: "Searched the catalog",
  list_my_saved: "Looked at your saved items",
  update_tracking: "Proposed a tracking change",
  create_reminder: "Proposed a reminder",
  create_email_draft: "Prepared an email draft",
  link_items: "Proposed a link",
  tailor_cv: "Proposed a tailored CV",
  web_lookup: "Looked it up on the web",
  read_document_excerpt: "Read a document",
  list_my_documents: "Looked at your documents",
};

/** How many earlier messages are sent to the model; older ones are left out (DECISIONS). */
export const CHAT_HISTORY_LIMIT = 24;
export const CHAT_MESSAGE_MAX = 8000;
/** Documents attached with the paperclip, per message. */
export const CHAT_MAX_ATTACHMENTS = 3;
