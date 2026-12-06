import { z } from "zod";
import { isCountryCode } from "@/lib/profile/reference";
import { isHttpUrl } from "@/lib/opportunities/normalize";
import { DISMISS_REASONS, RUN_MODES } from "@/lib/opportunities/constants";
import {
  DRAFT_LENGTHS,
  DRAFT_PURPOSES,
  DRAFT_REWRITES,
  OUTREACH_STATUSES,
  PRIORITY_GRADES,
  PROF_REPORT_REASONS,
  PROFESSOR_TITLES,
} from "./constants";

const text = (max: number) => z.string().trim().max(max, `At most ${max} characters`);
const optText = (max: number) => text(max).default("");
const url = text(2000).refine((v) => v === "" || isHttpUrl(v), "Enter a full http(s) link");
const reqUrl = (msg: string) => text(2000).min(1, msg).refine(isHttpUrl, "Enter a full http(s) link");
const country = z.string().refine((v) => v === "" || isCountryCode(v), "Pick a country").default("");
const tags = (maxItems: number, maxLen = 80) => z.array(text(maxLen).min(1)).max(maxItems).transform((v) => [...new Set(v)]).default([]);
const email = text(254).refine((v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "Enter an email address");

// --- AI extraction (untrusted; the pipeline keeps only what the page literally says) -------------------------

export const extractedProfessorSchema = z.object({
  fullName: z.string().describe("The person's name exactly as written on the page"),
  title: z.enum(PROFESSOR_TITLES),
  department: z.string().nullable(),
  lab: z.string().nullable(),
  labUrl: z.string().nullable().describe("A link that appears on the page"),
  university: z.string().nullable().describe("The institution the page says they work at NOW"),
  countryCode: z.string().nullable().describe("ISO 3166-1 alpha-2"),
  city: z.string().nullable(),
  researchAreas: z.array(z.string()).describe("Research areas named on the page, in the page's words"),
  summary: z.string().nullable().describe("Two neutral sentences about their research, from the page only"),
  emails: z.array(z.string()).describe("Email addresses copied character for character from the page. Never build one from the name."),
  phone: z.string().nullable(),
  profileUrl: z.string().nullable().describe("Their personal or faculty profile link, only if it appears on the page"),
  recruitingQuote: z.string().nullable().describe('An exact sentence showing they are looking for students, e.g. "I am currently seeking graduate students"'),
  supervisionLanguages: z.array(z.string()),
  instructionsQuote: z.string().nullable().describe("An exact sentence telling prospective students how (or how not) to contact them"),
  doNotEmail: z.boolean().describe("True only if the page asks prospective students not to email"),
  currentQuote: z.string().nullable().describe("An exact sentence showing they currently work at this institution"),
  joinedYear: z.number().nullable().describe("Year they joined this institution, only if stated"),
  movedFrom: z.string().nullable().describe("Institution they came from, only if the page says so"),
  emeritus: z.boolean().describe("Listed as emeritus, retired or former faculty"),
  evidence: z.array(z.object({ field: z.string(), quote: z.string() })).describe("Exact quotes from the page supporting each fact"),
});
export type ExtractedProfessor = z.infer<typeof extractedProfessorSchema>;

export const professorPageSchema = z.object({
  pageKind: z.enum(["profile", "directory", "lab", "news", "other"]),
  professors: z.array(extractedProfessorSchema),
  leads: z.array(z.string()).describe("Names of labs or researchers mentioned on the page that are worth searching for"),
});

export const professorQueriesSchema = z.object({
  clusters: z.array(z.string()).describe("Topic clusters expanded from the profile"),
  queries: z.array(z.object({ query: z.string(), language: z.string(), kind: z.enum(["topic", "recruiting", "directory", "named"]) })),
});

export const draftOutputSchema = z.object({
  subject: z.string(),
  body: z.string(),
  citations: z.array(z.object({ label: z.string(), url: z.string() })).describe("Sources for claims about the professor's work: only URLs given in the input"),
});

// --- Forms ---------------------------------------------------------------------------------------------------------

export const profRunRequestSchema = z.object({
  mode: z.enum(RUN_MODES),
  hint: optText(300),
  countries: z.array(z.string().refine(isCountryCode, "Unknown country")).max(20).default([]),
  topics: tags(15),
  recruitingOnly: z.boolean().default(false),
});
export type ProfRunRequestInput = z.input<typeof profRunRequestSchema>;

/** Adding or editing a professor by hand (SPEC §G.7): name, university and profile link are required. */
export const professorFormSchema = z.object({
  fullName: text(160).min(3, "Enter the name"),
  university: text(200).min(2, "Enter the university"),
  profileUrl: reqUrl("Enter their profile link"),
  title: z.enum(PROFESSOR_TITLES).default("unknown"),
  department: optText(200),
  lab: optText(200),
  labUrl: url.default(""),
  country,
  city: optText(120),
  researchAreas: tags(20),
  researchSummary: optText(2000),
  emails: z.array(email).max(5).default([]),
  supervisionLanguages: tags(6, 40),
  applicationInstructions: optText(2000),
  doNotEmail: z.boolean().default(false),
});
export type ProfessorFormInput = z.input<typeof professorFormSchema>;
export type ProfessorForm = z.output<typeof professorFormSchema>;

export const outreachStatusSchema = z.object({
  status: z.enum(OUTREACH_STATUSES),
  note: optText(1000),
});

export const outreachUpdateSchema = z.object({
  priority: z.enum([...PRIORITY_GRADES, ""]).default(""),
  followUpAt: z.string().refine((v) => v === "" || /^\d{4}-\d{2}-\d{2}$/.test(v), "Use the date picker").default(""),
  nextAction: optText(300),
  notes: optText(10_000),
});
export type OutreachUpdateInput = z.input<typeof outreachUpdateSchema>;

export const markSentSchema = z.object({
  to: email,
  subject: text(300).min(1, "Enter the subject"),
  body: text(20_000).min(1, "Enter the email text"),
  sentAt: z.string().refine((v) => v === "" || !Number.isNaN(Date.parse(v)), "Pick a date and time").default(""),
  attachments: z.array(text(200).min(1)).max(10).default([]),
});
export type MarkSentInput = z.input<typeof markSentSchema>;

export const replySchema = z.object({
  at: z.string().refine((v) => v === "" || !Number.isNaN(Date.parse(v)), "Pick a date").default(""),
  summary: optText(4000),
  outcome: z.enum(["replied", "meeting_offered", "positive", "on_hold", "declined", "bounced"]),
});
export type ReplyInput = z.input<typeof replySchema>;

export const noteSchema = z.object({ text: text(4000).min(1, "Write a note") });

export const draftRequestSchema = z.object({
  purpose: z.enum(DRAFT_PURPOSES),
  language: text(40).min(2).default("English"),
  length: z.enum(DRAFT_LENGTHS).default("short"),
  to: z.string().default(""),
  points: z.array(text(300).min(1)).max(8).default([]),
  attachments: z.array(text(200).min(1)).max(8).default([]),
  opportunityId: z.string().uuid().or(z.literal("")).default(""),
  confirmDoNotEmail: z.boolean().default(false),
});
export type DraftRequestInput = z.input<typeof draftRequestSchema>;

export const draftEditSchema = z.object({
  subject: text(300),
  body: text(20_000),
});

export const draftRewriteSchema = z.object({
  kind: z.enum(DRAFT_REWRITES),
  language: optText(40),
});

export const addEmailSchema = z.object({
  email,
  sourceUrl: reqUrl("Enter the page where this address appears"),
});

export const profReportSchema = z.object({
  reason: z.enum(PROF_REPORT_REASONS),
  note: optText(1000),
});

export const profSuggestSchema = z.object({
  field: text(60).min(1, "Pick a field"),
  value: text(2000).min(1, "Enter the corrected value"),
  sourceUrl: reqUrl("Enter the page that shows it"),
});

export const profDismissSchema = z.object({ reason: z.enum(DISMISS_REASONS).or(z.literal("")).default("") });

/** Affiliation check on one page found by searching the professor's name (BP §6A.1 step 6). */
export const sightingSchema = z.object({
  mentioned: z.boolean().describe("The page is about this person (same name)"),
  currentHere: z.boolean().describe("The page says they CURRENTLY work at the institution that publishes the page"),
  university: z.string().nullable().describe("That institution's name"),
  countryCode: z.string().nullable(),
  currentQuote: z.string().nullable().describe("Exact sentence from the page showing the current position"),
  joinedYear: z.number().nullable().describe("Year they joined, only if stated"),
  movedFrom: z.string().nullable().describe("Previous institution, only if the page says so"),
  movedQuote: z.string().nullable().describe("Exact sentence stating the move or the previous institution"),
  emails: z.array(z.string()).describe("This person's email addresses copied exactly from the page"),
  recruitingQuote: z.string().nullable(),
  emeritus: z.boolean(),
});
