import { normalizeText } from "./normalize";

/**
 * Fit and eligibility (SPEC §E.3.5, §F.7). Pure and deterministic: every reason
 * cites a real profile value and a real opportunity fact. Semantic (pgvector)
 * matching joins this score when embeddings land (Phase 5).
 */

export type ProfileLite = {
  topics: string[];
  researchInterests: string | null;
  skills: { name: string }[];
  targetCountries: string[];
  degreeTypes: string[];
  fundingRequirement: string | null;
  citizenships: string[];
  residenceCountry: string | null;
  education: { level: string; gpa: string; gpaScale: string }[];
  testScores: { test: string; overall: string }[];
  studyLanguages: string[];
};

export type OpportunityLite = {
  title: string;
  type: string;
  description: string | null;
  topics: string[];
  country: string | null;
  degreeLevels: string[];
  fundingType: string;
  eligibilityScope: string;
  eligibleCitizenships: string[];
  minGpa: number | null;
  minGpaScale: string | null;
  languageRequirements: { test: string; minimum: string }[];
  languages: string[];
};

export type Fit = { grade: "A" | "B" | "C"; score: number; reasons: string[] };

const WANTED_LEVEL: Record<string, string[]> = {
  research_masters: ["master"],
  course_masters: ["master"],
  phd: ["phd"],
  postdoc: ["postdoc"],
  research_internship: ["bachelor", "master", "phd"],
  summer_school: ["bachelor", "master", "phd"],
  exchange: ["bachelor", "master"],
  scholarship_only: ["bachelor", "master", "phd", "postdoc"],
};
const WANTED_TYPES: Record<string, string[]> = {
  research_masters: ["program", "scholarship", "funded_position", "fellowship"],
  course_masters: ["program", "scholarship"],
  phd: ["program", "scholarship", "funded_position", "fellowship"],
  postdoc: ["funded_position", "fellowship"],
  research_internship: ["research_internship"],
  summer_school: ["summer_school"],
  exchange: ["exchange"],
  scholarship_only: ["scholarship", "fellowship"],
};

function words(s: string): Set<string> {
  return new Set(normalizeText(s).split(" ").filter((w) => w.length > 2));
}

/** Topics from the profile that appear in the opportunity's topics, title or description. */
export function matchedTopics(profile: ProfileLite, opp: OpportunityLite): string[] {
  return matchedTopicsIn(profile, [opp.title, opp.description ?? "", ...opp.topics]);
}

/** Profile topics and skills that appear in any of the given texts. */
export function matchedTopicsIn(profile: Pick<ProfileLite, "topics" | "skills">, texts: string[]): string[] {
  const hay = normalizeText(texts.join(" "));
  const hayWords = words(hay);
  const out: string[] = [];
  for (const topic of [...profile.topics, ...profile.skills.map((s) => s.name)]) {
    const t = normalizeText(topic);
    if (!t) continue;
    const tw = [...words(t)];
    if (hay.includes(t) || (tw.length > 1 && tw.filter((w) => hayWords.has(w)).length >= Math.ceil(tw.length * 0.66))) out.push(topic);
  }
  return [...new Set(out)];
}

export function fitScore(profile: ProfileLite, opp: OpportunityLite): Fit {
  const reasons: string[] = [];
  let score = 0;
  const topics = matchedTopics(profile, opp);
  if (topics.length) {
    score += Math.min(45, 20 + topics.length * 10);
    reasons.push(`Mentions your ${topics.length === 1 ? "topic" : "topics"}: ${topics.slice(0, 4).join(", ")}`);
  }
  if (opp.country && profile.targetCountries.includes(opp.country)) {
    score += 20;
    reasons.push("In one of your target countries");
  }
  const levels = new Set(profile.degreeTypes.flatMap((d) => WANTED_LEVEL[d] ?? []));
  if (opp.degreeLevels.some((l) => levels.has(l) || l === "any")) {
    score += 10;
    reasons.push("At the degree level you are looking for");
  }
  const types = new Set(profile.degreeTypes.flatMap((d) => WANTED_TYPES[d] ?? []));
  if (types.has(opp.type)) score += 5;
  if (opp.fundingType === "full") {
    score += profile.fundingRequirement === "full_only" ? 20 : 10;
    reasons.push("Fully funded");
  } else if (opp.fundingType === "partial" && profile.fundingRequirement !== "full_only") {
    score += 8;
    reasons.push("Partly funded");
  } else if (profile.fundingRequirement === "full_only" && (opp.fundingType === "none" || opp.fundingType === "partial")) {
    score -= 20;
  }
  const elig = eligibility(profile, opp).find((e) => e.key === "citizenship");
  if (elig?.status === "not_met") score -= 30;
  score = Math.max(0, Math.min(100, score));
  const grade = score >= 60 && topics.length ? "A" : score >= 35 ? "B" : "C";
  return { grade, score, reasons };
}

export type EligibilityItem = { key: string; requirement: string; status: "meets" | "not_met" | "unknown"; detail: string };

const SCALE_MAX: Record<string, number> = { "4": 4, "5": 5, "10": 10, "20": 20, "100": 100, percent: 100 };

function toFraction(value: number, scale: string | null | undefined): number | null {
  const max = SCALE_MAX[String(scale ?? "").replace(/^out of\s*/i, "").trim()] ?? null;
  return max ? value / max : null;
}

/** Advisory eligibility check (SPEC §F.7). Unknown whenever either side is missing. */
export function eligibility(profile: ProfileLite, opp: OpportunityLite): EligibilityItem[] {
  const items: EligibilityItem[] = [];
  // Citizenship
  if (opp.eligibilityScope === "any") {
    items.push({ key: "citizenship", requirement: "Open to all nationalities", status: "meets", detail: "No nationality restriction is stated." });
  } else if (opp.eligibilityScope === "list" && opp.eligibleCitizenships.length) {
    const ok = profile.citizenships.some((c) => opp.eligibleCitizenships.includes(c));
    items.push({
      key: "citizenship",
      requirement: "Listed nationalities only",
      status: profile.citizenships.length ? (ok ? "meets" : "not_met") : "unknown",
      detail: ok ? "One of your citizenships is on the list." : profile.citizenships.length ? "None of your citizenships is on the list." : "Add your citizenship to your profile.",
    });
  } else if (opp.eligibilityScope === "domestic") {
    const ok = opp.country ? profile.citizenships.includes(opp.country) : false;
    items.push({
      key: "citizenship",
      requirement: "Domestic applicants only",
      status: opp.country && profile.citizenships.length ? (ok ? "meets" : "not_met") : "unknown",
      detail: ok ? "You are a citizen of the host country." : "Usually citizens or permanent residents of the host country only.",
    });
  } else {
    items.push({ key: "citizenship", requirement: "Nationality", status: "unknown", detail: "Not stated on the official page." });
  }
  // GPA
  if (opp.minGpa !== null) {
    const req = toFraction(opp.minGpa, opp.minGpaScale);
    const best = profile.education
      .map((e) => (e.gpa ? toFraction(Number(e.gpa), e.gpaScale) : null))
      .filter((v): v is number => v !== null && Number.isFinite(v))
      .sort((a, b) => b - a)[0];
    items.push({
      key: "gpa",
      requirement: `Minimum GPA ${opp.minGpa}${opp.minGpaScale ? ` (${opp.minGpaScale})` : ""}`,
      status: req === null || best === undefined ? "unknown" : best + 1e-9 >= req ? "meets" : "not_met",
      detail: best === undefined ? "Add your GPA to your profile." : req === null ? "The scale is not stated, so it can't be compared." : "Compared on the same scale.",
    });
  }
  // Language tests
  for (const r of opp.languageRequirements) {
    const mine = profile.testScores.find((t) => normalizeText(t.test) === normalizeText(r.test));
    const need = Number.parseFloat(r.minimum);
    const have = mine ? Number.parseFloat(mine.overall) : NaN;
    items.push({
      key: `test:${r.test}`,
      requirement: `${r.test} ${r.minimum}`,
      status: !mine || !Number.isFinite(need) || !Number.isFinite(have) ? "unknown" : have >= need ? "meets" : "not_met",
      detail: mine ? `Your ${mine.test}: ${mine.overall}.` : `No ${r.test} score in your profile.`,
    });
  }
  return items;
}
