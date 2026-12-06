import type { OpportunityFormInput } from "./schemas";

type Row = {
  title: string;
  type: OpportunityFormInput["type"];
  officialUrl: string;
  institution: string | null;
  department: string | null;
  lab: string | null;
  provider: string | null;
  country: string | null;
  city: string | null;
  timezone: string | null;
  description: string | null;
  degreeLevels: string[];
  topics: string[];
  languages: string[];
  thesisMode: OpportunityFormInput["thesisMode"];
  eligibilityScope: OpportunityFormInput["eligibilityScope"];
  eligibleCitizenships: string[];
  minGpa: number | null;
  minGpaScale: string | null;
  eligibilityNotes: string | null;
  fundingType: OpportunityFormInput["fundingType"];
  stipendAmount: number | null;
  stipendCurrency: string | null;
  stipendPeriod: string | null;
  tuitionAmount: number | null;
  tuitionCurrency: string | null;
  tuitionPeriod: string | null;
  applicationFee: number | null;
  applicationFeeCurrency: string | null;
  opensAt: Date | null;
  rolling: boolean;
  startTerms: string[];
  applicationRoute: OpportunityFormInput["applicationRoute"];
  portalUrl: string | null;
  contactEmail: string | null;
  requiredDocuments: string[];
  instructions: string | null;
};

function localParts(instant: Date, tz: string | null) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz || "UTC", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(instant);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const time = `${get("hour")}:${get("minute")}`;
  return { date: `${get("year")}-${get("month")}-${get("day")}`, time: time === "23:59" ? "" : time };
}

/** Form values for a new item (row = null) or for editing an existing one. */
export function opportunityFormDefaults(row: Row | null, deadlines: { label: string | null; dueAt: Date }[] = []): OpportunityFormInput {
  if (!row) {
    return {
      title: "",
      type: "program",
      officialUrl: "",
      institution: "",
      department: "",
      lab: "",
      provider: "",
      country: "",
      city: "",
      timezone: "",
      description: "",
      degreeLevels: [],
      topics: [],
      languages: [],
      thesisMode: "unknown",
      eligibilityScope: "unknown",
      eligibleCitizenships: [],
      minGpa: "",
      minGpaScale: "",
      eligibilityNotes: "",
      fundingType: "unknown",
      stipendAmount: "",
      stipendCurrency: "",
      stipendPeriod: "",
      tuitionAmount: "",
      tuitionCurrency: "",
      tuitionPeriod: "",
      applicationFee: "",
      applicationFeeCurrency: "",
      opensOn: "",
      rolling: false,
      deadlines: [],
      startTerms: [],
      applicationRoute: "unknown",
      portalUrl: "",
      contactEmail: "",
      requiredDocuments: [],
      instructions: "",
    };
  }
  const s = (v: string | null) => v ?? "";
  const n = (v: number | null) => (v === null ? "" : v);
  return {
    title: row.title,
    type: row.type,
    officialUrl: row.officialUrl,
    institution: s(row.institution),
    department: s(row.department),
    lab: s(row.lab),
    provider: s(row.provider),
    country: s(row.country),
    city: s(row.city),
    timezone: s(row.timezone),
    description: s(row.description),
    degreeLevels: row.degreeLevels as OpportunityFormInput["degreeLevels"],
    topics: row.topics,
    languages: row.languages,
    thesisMode: row.thesisMode,
    eligibilityScope: row.eligibilityScope,
    eligibleCitizenships: row.eligibleCitizenships,
    minGpa: n(row.minGpa),
    minGpaScale: s(row.minGpaScale),
    eligibilityNotes: s(row.eligibilityNotes),
    fundingType: row.fundingType,
    stipendAmount: n(row.stipendAmount),
    stipendCurrency: s(row.stipendCurrency),
    stipendPeriod: s(row.stipendPeriod) as OpportunityFormInput["stipendPeriod"],
    tuitionAmount: n(row.tuitionAmount),
    tuitionCurrency: s(row.tuitionCurrency),
    tuitionPeriod: s(row.tuitionPeriod) as OpportunityFormInput["tuitionPeriod"],
    applicationFee: n(row.applicationFee),
    applicationFeeCurrency: s(row.applicationFeeCurrency),
    opensOn: row.opensAt ? localParts(row.opensAt, row.timezone).date : "",
    rolling: row.rolling,
    deadlines: deadlines.map((d) => ({ label: d.label ?? "", ...localParts(d.dueAt, row.timezone) })),
    startTerms: row.startTerms,
    applicationRoute: row.applicationRoute,
    portalUrl: s(row.portalUrl),
    contactEmail: s(row.contactEmail),
    requiredDocuments: row.requiredDocuments,
    instructions: s(row.instructions),
  };
}
