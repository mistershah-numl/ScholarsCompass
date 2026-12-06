import { normalizeText } from "@/lib/opportunities/normalize";
import { matchedTopicsIn, type ProfileLite } from "@/lib/opportunities/fit";
import type { AffiliationClaim } from "@/lib/scholar";
import type { ActivityLevel, EmailState, PriorityGrade } from "./constants";
import { sameUniversity } from "./normalize";

/**
 * Professor verification rules (BP §6A.1 step 6, SPEC §G.2). Pure functions so the
 * recorded-fixture tests can pin them down: the newest official source wins, emails
 * are only ever copied from pages, and anything unconfirmed is not shown.
 */

const ACADEMIC_TLD = /\.(edu|ac\.[a-z]{2}|edu\.[a-z]{2}|ac\.[a-z]{2}\.[a-z]{2})$/i;
const ACRONYM_SKIP = new Set(["of", "the", "and", "de", "la", "le", "du", "des", "et", "at", "in"]);
const GENERIC = new Set(["university", "universite", "universidad", "college", "institute", "institut", "school", "campus", "faculty", "department", "the", "and"]);

/** Does this host belong to the named university? (ok.ubc.ca ↔ UBC Okanagan, concordia.ca ↔ Concordia University) */
export function hostMatchesUniversity(host: string, university: string | null | undefined): boolean {
  if (!university) return false;
  const labels = host.toLowerCase().replace(/^www\./, "").split(".");
  const words = normalizeText(university).split(" ").filter(Boolean);
  const distinctive = words.filter((w) => w.length >= 4 && !GENERIC.has(w));
  if (distinctive.some((w) => labels.some((l) => l === w || (w.length >= 5 && l.includes(w))))) return true;
  // A name that is itself an acronym ("UBC Okanagan" on ok.ubc.ca).
  if (words.some((w) => w.length === 3 && !ACRONYM_SKIP.has(w) && labels.slice(0, -1).includes(w))) return true;
  const acr = words
    .filter((w) => !ACRONYM_SKIP.has(w))
    .map((w) => w[0])
    .join("");
  return acr.length >= 3 && labels.some((l) => l.length >= 3 && (acr.startsWith(l) || l.startsWith(acr)));
}

/** An official page: the university's own site, or an academic domain. Listing sites never count. */
export function isOfficialPage(url: string, university: string | null | undefined, isAggregator: (u: string) => boolean): boolean {
  if (isAggregator(url)) return false;
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  return hostMatchesUniversity(host, university) || ACADEMIC_TLD.test(host);
}

/** A page that names the person as current faculty at `university`, with the quote that says so. */
export type Sighting = {
  university: string;
  country: string | null;
  url: string;
  official: boolean;
  /** Year the page says they joined this university, if stated. */
  joinedYear: number | null;
  /** The page says they came from this university ("formerly at X", "joined us from X"). */
  movedFrom: string | null;
  emails: string[];
};

export type AffiliationDecision =
  | { status: "confirmed"; university: string; country: string | null; url: string; movedFrom: string | null; detail: string }
  | { status: "moved_unverifiable"; from: string; to: string; detail: string }
  | { status: "unverifiable"; detail: string };

/**
 * Decide the current affiliation. `discovered` is the page where the professor was
 * found; `sightings` are the official pages read during the affiliation check
 * (`"<name>" professor` searches); `claims` come from OpenAlex/ORCID/etc.
 */
export function decideAffiliation(input: { discovered: Sighting; sightings: Sighting[]; claims: AffiliationClaim[] }): AffiliationDecision {
  const { discovered, claims } = input;
  const official = [discovered, ...input.sightings].filter((s) => s.official);
  const at = (uni: string) => official.filter((s) => sameUniversity(s.university, uni));

  // Evidence that the discovered affiliation has ended.
  const atOld = claims.filter((c) => sameUniversity(c.university, discovered.university));
  const elsewhere = claims.filter((c) => !sameUniversity(c.university, discovered.university) && c.current && !c.ended);
  const newestElsewhere = [...elsewhere].sort((a, b) => (b.lastYear ?? b.firstYear ?? 0) - (a.lastYear ?? a.firstYear ?? 0))[0];
  const oldLast = Math.max(0, ...atOld.map((c) => c.lastYear ?? 0));
  const ended =
    atOld.some((c) => c.ended) ||
    (newestElsewhere !== undefined && atOld.length > 0 && !atOld.some((c) => c.current) && (newestElsewhere.lastYear ?? newestElsewhere.firstYear ?? 0) > oldLast);

  // An official page at another university that says they moved from the discovered one.
  const pageMove = input.sightings.find(
    (s) => s.official && !sameUniversity(s.university, discovered.university) && ((s.movedFrom && sameUniversity(s.movedFrom, discovered.university)) || (s.joinedYear !== null && ended)),
  );
  if (pageMove) {
    return { status: "confirmed", university: pageMove.university, country: pageMove.country, url: pageMove.url, movedFrom: discovered.university, detail: "An official page shows the move." };
  }

  if (ended && newestElsewhere) {
    const confirm = at(newestElsewhere.university)[0];
    if (confirm) {
      return { status: "confirmed", university: confirm.university, country: confirm.country, url: confirm.url, movedFrom: discovered.university, detail: `Now listed at ${confirm.university}.` };
    }
    return {
      status: "moved_unverifiable",
      from: discovered.university,
      to: newestElsewhere.university,
      detail: `Scholarly records say they moved to ${newestElsewhere.university}, but no official page there was found.`,
    };
  }

  if (discovered.official) {
    return { status: "confirmed", university: discovered.university, country: discovered.country, url: discovered.url, movedFrom: null, detail: "Listed on an official page." };
  }
  // Found on a non-official page: an official sighting must confirm the affiliation.
  const sameUni = at(discovered.university)[0];
  const pick = sameUni ?? official.find((s) => claims.some((c) => c.current && sameUniversity(c.university, s.university))) ?? official[0];
  if (pick) return { status: "confirmed", university: pick.university, country: pick.country, url: pick.url, movedFrom: null, detail: "Confirmed on an official page." };
  return { status: "unverifiable", detail: "No official page confirms the current affiliation." };
}

export type EmailFinding = { email: string; state: EmailState; sourceUrl: string };

/**
 * Emails are stored only when literally present on a page that was read (SPEC §G.2).
 * Verified: on an official page of the current university. Outdated: on the old
 * university's page after a move. Unverified: anywhere else. A proposed address that
 * is not on any page is dropped, never "fixed".
 */
export function classifyEmails(proposed: string[], decision: Extract<AffiliationDecision, { status: "confirmed" }>, pages: Sighting[]): EmailFinding[] {
  const out = new Map<string, EmailFinding>();
  for (const email of proposed) {
    const sources = pages.filter((p) => p.emails.includes(email));
    if (!sources.length) continue;
    const current = sources.find((p) => p.official && sameUniversity(p.university, decision.university));
    const old = decision.movedFrom ? sources.find((p) => sameUniversity(p.university, decision.movedFrom)) : undefined;
    const finding: EmailFinding = current
      ? { email, state: "verified", sourceUrl: current.url }
      : old
        ? { email, state: "outdated", sourceUrl: old.url }
        : { email, state: "unverified", sourceUrl: sources[0].url };
    const key = email.toLowerCase();
    const prev = out.get(key);
    if (!prev || rank(finding.state) > rank(prev.state)) out.set(key, finding);
  }
  return [...out.values()];
}
const rank = (s: EmailState) => (s === "verified" ? 2 : s === "unverified" ? 1 : 0);

export function activityFrom(recentCount: number | null, emeritus: boolean): ActivityLevel {
  if (recentCount === null) return "unknown";
  if (emeritus) return recentCount >= 3 ? "low" : "none";
  return recentCount >= 3 ? "active" : recentCount >= 1 ? "low" : "none";
}

export type ProfessorFit = { grade: PriorityGrade; score: number; why: string; matched: string[]; semantic: number | null };

/**
 * Fit = semantic similarity (when embeddings are on) + topic overlap + recruiting
 * signal (BP §6A.1 step 7). "Why" cites only real profile topics and quoted signals.
 */
export function professorFit(
  profile: Pick<ProfileLite, "topics" | "skills">,
  prof: { researchAreas: string[]; summary: string | null; workTitles: string[]; scholarTopics: string[]; recruitingQuote: string | null; activity: ActivityLevel; emeritus: boolean },
  semantic: number | null,
): ProfessorFit {
  const matched = matchedTopicsIn(profile, [...prof.researchAreas, prof.summary ?? "", ...prof.workTitles, ...prof.scholarTopics]);
  const keyword = Math.min(1, matched.length / 3);
  const recruiting = prof.recruitingQuote ? 1 : 0;
  const sem = semantic === null ? null : Math.max(0, Math.min(1, (semantic - 0.2) / 0.5));
  let score = sem === null ? 0.65 * keyword + 0.35 * recruiting : 0.45 * sem + 0.35 * keyword + 0.2 * recruiting;
  if (prof.emeritus || prof.activity === "none") score *= 0.5;
  else if (prof.activity === "low") score *= 0.85;
  const strongOverlap = matched.length >= 2 || (sem !== null && sem >= 0.6 && matched.length >= 1);
  let grade: PriorityGrade = strongOverlap && recruiting ? "A" : matched.length >= 1 || (sem !== null && sem >= 0.5) ? "B" : "C";
  if ((prof.emeritus || prof.activity === "none") && grade !== "C") grade = "C";
  const parts: string[] = [];
  if (matched.length) parts.push(`Works on ${matched.slice(0, 3).join(", ")}, ${matched.length === 1 ? "a topic" : "topics"} in your profile`);
  if (sem !== null && sem >= 0.5) parts.push("their research is close to your profile");
  if (prof.recruitingQuote) parts.push(`their page says: “${prof.recruitingQuote.slice(0, 140)}”`);
  if (prof.emeritus) parts.push("listed as emeritus or retired");
  else if (prof.activity === "none") parts.push("no papers found in the last three years");
  const why = parts.length ? `${parts.join("; ")}.`.replace(/^./, (c) => c.toUpperCase()) : "Little overlap with your topics.";
  return { grade, score: Math.round(score * 100), why, matched, semantic };
}
