import { z } from "zod";
import { isCountryCode } from "@/lib/profile/reference";
import { CURRENCIES } from "@/lib/constants";
import {
  APPLICATION_ROUTES,
  APPLICATION_STATUSES,
  CLOSED_STATUSES,
  DISMISS_REASONS,
  ELIGIBILITY_SCOPES,
  FUNDING_TYPES,
  INTERVIEW_MODES,
  MONEY_PERIODS,
  OPP_DEGREE_LEVELS,
  OPPORTUNITY_TYPES,
  PRIORITIES,
  PROBLEM_REASONS,
  RUN_MODES,
  THESIS_MODES,
} from "./constants";
import { isHttpUrl } from "./normalize";

const text = (max: number) => z.string().trim().max(max, `At most ${max} characters`);
const optText = (max: number) => text(max).default("");
const url = text(2000).refine((v) => v === "" || isHttpUrl(v), "Enter a full http(s) link");
const reqUrl = text(2000).min(1, "Enter the official link").refine(isHttpUrl, "Enter a full http(s) link");
const money = z
  .union([z.number(), z.string()])
  .transform((v) => (v === "" || v === null ? null : Number(v)))
  .refine((v) => v === null || (Number.isFinite(v) && v >= 0 && v < 1e9), "Enter a positive amount")
  .nullable()
  .default(null);
const currency = z.string().refine((v) => v === "" || (CURRENCIES as readonly string[]).includes(v), "Pick a currency").default("");
const country = z.string().refine((v) => v === "" || isCountryCode(v), "Pick a country").default("");
const isoDate = z.string().refine((v) => v === "" || /^\d{4}-\d{2}-\d{2}$/.test(v), "Use the date picker").default("");
const tags = (maxItems: number, maxLen = 80) => z.array(text(maxLen).min(1)).max(maxItems).transform((v) => [...new Set(v)]).default([]);

export const deadlineInputSchema = z.object({
  label: optText(80),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"),
  time: z.string().refine((v) => v === "" || /^\d{2}:\d{2}$/.test(v), "Use HH:MM").default(""),
});

/** Adding or editing an opportunity by hand (SPEC §F.9): only title, type and official link are required. */
export const opportunityFormSchema = z.object({
  title: text(300).min(3, "Enter the title"),
  type: z.enum(OPPORTUNITY_TYPES),
  officialUrl: reqUrl,
  institution: optText(200),
  department: optText(200),
  lab: optText(200),
  provider: optText(200),
  country,
  city: optText(120),
  timezone: optText(64),
  description: optText(4000),
  degreeLevels: z.array(z.enum(OPP_DEGREE_LEVELS)).max(5).default([]),
  topics: tags(20),
  languages: tags(6, 40),
  thesisMode: z.enum(THESIS_MODES).default("unknown"),
  eligibilityScope: z.enum(ELIGIBILITY_SCOPES).default("unknown"),
  eligibleCitizenships: z.array(z.string().refine(isCountryCode, "Unknown country")).max(250).default([]),
  minGpa: money,
  minGpaScale: optText(10),
  eligibilityNotes: optText(2000),
  fundingType: z.enum(FUNDING_TYPES).default("unknown"),
  stipendAmount: money,
  stipendCurrency: currency,
  stipendPeriod: z.enum(["", ...MONEY_PERIODS]).default(""),
  tuitionAmount: money,
  tuitionCurrency: currency,
  tuitionPeriod: z.enum(["", ...MONEY_PERIODS]).default(""),
  applicationFee: money,
  applicationFeeCurrency: currency,
  opensOn: isoDate,
  rolling: z.boolean().default(false),
  deadlines: z.array(deadlineInputSchema).max(10).default([]),
  startTerms: tags(6, 40),
  applicationRoute: z.enum(APPLICATION_ROUTES).default("unknown"),
  portalUrl: url.default(""),
  contactEmail: z.string().trim().refine((v) => v === "" || z.email().safeParse(v).success, "Enter a valid email").default(""),
  requiredDocuments: tags(20, 120),
  instructions: optText(4000),
});
export type OpportunityFormInput = z.input<typeof opportunityFormSchema>;
export type OpportunityFormData = z.output<typeof opportunityFormSchema>;

/**
 * What the model may return for one page (BP §6A.1.5). Every optional field is
 * nullable (structured-output friendly). Facts must come with exact quotes; the
 * pipeline drops any quote that is not literally on the page.
 */
export const extractedOpportunitySchema = z.object({
  title: z.string(),
  type: z.enum(OPPORTUNITY_TYPES),
  institution: z.string().nullable(),
  department: z.string().nullable(),
  lab: z.string().nullable(),
  provider: z.string().nullable(),
  countryCode: z.string().nullable().describe("ISO 3166-1 alpha-2 code of the host country"),
  city: z.string().nullable(),
  timezone: z.string().nullable().describe("IANA time zone of the institution, e.g. America/Toronto"),
  summary: z.string().nullable().describe("Two neutral sentences describing the opportunity, from the page only"),
  degreeLevels: z.array(z.enum(OPP_DEGREE_LEVELS)),
  topics: z.array(z.string()).describe("Fields or research topics named on the page"),
  languages: z.array(z.string()).describe("Languages of instruction or supervision"),
  thesisMode: z.enum(THESIS_MODES),
  eligibilityScope: z.enum(ELIGIBILITY_SCOPES),
  eligibleCitizenships: z.array(z.string()).describe("ISO alpha-2 codes, only if the page lists eligible countries"),
  minGpa: z.number().nullable(),
  minGpaScale: z.string().nullable(),
  languageRequirements: z.array(z.object({ test: z.string(), minimum: z.string() })),
  eligibilityNotes: z.string().nullable(),
  fundingType: z.enum(FUNDING_TYPES),
  stipendAmount: z.number().nullable(),
  stipendCurrency: z.string().nullable(),
  stipendPeriod: z.enum(MONEY_PERIODS).nullable(),
  tuitionAmount: z.number().nullable(),
  tuitionCurrency: z.string().nullable(),
  tuitionPeriod: z.enum(MONEY_PERIODS).nullable(),
  applicationFee: z.number().nullable(),
  applicationFeeCurrency: z.string().nullable(),
  feeWaiver: z.boolean().nullable(),
  opensOn: z.string().nullable().describe("YYYY-MM-DD when applications open, if stated"),
  rolling: z.boolean().describe("True only if the page says applications are reviewed on a rolling basis or accepted year-round"),
  deadlines: z.array(
    z.object({
      label: z.string().nullable(),
      date: z.string().describe("YYYY-MM-DD"),
      time: z.string().nullable().describe("HH:MM 24h local time, if stated"),
      quote: z.string().describe("The exact sentence from the page that states this deadline"),
    }),
  ),
  startTerms: z.array(z.string()),
  intakeYear: z.number().int().nullable(),
  applicationRoute: z.enum(APPLICATION_ROUTES),
  portalUrl: z.string().nullable(),
  contactEmail: z.string().nullable().describe("Only if literally written on the page"),
  requiredDocuments: z.array(z.string()),
  instructions: z.string().nullable().describe("Application instructions quoted from the page"),
  evidence: z
    .array(z.object({ field: z.string(), quote: z.string() }))
    .describe("Exact quotes from the page supporting each fact: title, funding, stipend, tuition, eligibility, gpa, opening date, rolling, route"),
});
export type ExtractedOpportunity = z.infer<typeof extractedOpportunitySchema>;

export const pageExtractionSchema = z.object({
  opportunities: z.array(extractedOpportunitySchema).describe("Empty if the page does not describe a specific opportunity"),
});

export const discoveryQueriesSchema = z.object({
  queries: z.array(z.object({ query: z.string(), language: z.string() })),
});

export const runRequestSchema = z.object({
  mode: z.enum(RUN_MODES),
  hint: optText(300),
  countries: z.array(z.string().refine(isCountryCode, "Unknown country")).max(20).default([]),
  types: z.array(z.enum(OPPORTUNITY_TYPES)).max(8).default([]),
  topics: tags(15),
});
export type RunRequestInput = z.input<typeof runRequestSchema>;

export const trackingSchema = z.object({
  priority: z.enum(PRIORITIES),
  personalDeadline: isoDate,
  notes: optText(10_000),
  applicationRef: optText(120),
  submittedAt: isoDate,
  decisionAt: isoDate,
  outcome: optText(500),
});
export type TrackingInput = z.input<typeof trackingSchema>;

export const checklistSchema = z.object({
  items: z.array(z.object({ label: text(120).min(1, "Enter the item"), done: z.boolean() })).max(40),
});

export const moveSchema = z.object({
  status: z.enum(APPLICATION_STATUSES),
  submittedAt: isoDate,
  interviewDate: isoDate,
  interviewTime: z.string().refine((v) => v === "" || /^\d{2}:\d{2}$/.test(v), "Use HH:MM").default(""),
  interviewMode: z.enum(["", ...INTERVIEW_MODES]).default(""),
});
export type MoveInput = z.input<typeof moveSchema>;

export const closedStatusSchema = z.enum(CLOSED_STATUSES);

export const dismissSchema = z.object({ reason: z.enum(["", ...DISMISS_REASONS]).default("") });

export const problemReportSchema = z.object({
  reason: z.enum(PROBLEM_REASONS),
  note: optText(1000),
});

export const suggestEditSchema = z.object({
  field: text(60).min(1, "Pick a field"),
  value: text(2000).min(1, "Enter the corrected value"),
  sourceUrl: reqUrl,
});

export const personalDeadlineSchema = z.object({
  title: text(200).min(1, "Enter a title"),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"),
  time: z.string().refine((v) => v === "" || /^\d{2}:\d{2}$/.test(v), "Use HH:MM").default(""),
  url: url.default(""),
});

export { currency as currencyField, country as countryField };
export const BULK_ACTIONS = ["status", "priority", "archive", "unarchive", "remove"] as const;
export const bulkSchema = z.object({
  ids: z.array(z.uuid()).min(1, "Select at least one item").max(200),
  action: z.enum(BULK_ACTIONS),
  status: z.enum(APPLICATION_STATUSES).optional(),
  priority: z.enum(PRIORITIES).optional(),
});
