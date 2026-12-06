import { normalizeText } from "@/lib/opportunities/normalize";

/** Name and affiliation normalisation for professor dedup (SPEC §F.5 rules applied to §G). */

const HONORIFICS = /\b(prof(essor)?|dr|docteur|doctor|mr|mrs|ms|mx|sir|phd|ph d|peng|p eng|frsc|fieee|ieee fellow|msc|mba|pr)\b/g;

export function normalizeName(name: string): string {
  return normalizeText(name).replace(HONORIFICS, " ").replace(/\s+/g, " ").trim();
}

const UNI_STOP = new Set([
  "university", "universite", "universidad", "universitat", "universita", "universiteit", "uni", "of", "the", "de", "la", "le", "du",
  "des", "et", "and", "at", "in", "college", "institute", "institut", "school", "campus",
]);
const ACRONYM_SKIP = new Set(["of", "the", "and", "de", "la", "le", "du", "des", "et", "at", "in"]);

function uniTokens(s: string): string[] {
  return normalizeText(s)
    .split(" ")
    .filter((t) => t && !UNI_STOP.has(t));
}

function acronym(s: string): string {
  return normalizeText(s)
    .split(" ")
    .filter((t) => t && !ACRONYM_SKIP.has(t))
    .map((t) => t[0])
    .join("");
}

function acronymMatch(short: string, long: string): boolean {
  const ts = normalizeText(short).split(" ").filter(Boolean);
  const acr = acronym(long);
  const tl = new Set(uniTokens(long));
  return ts.some((t) => t.length >= 3 && acr.startsWith(t) && ts.filter((x) => x !== t && !UNI_STOP.has(x)).every((x) => tl.has(x)));
}

/** "UBC Okanagan" ~ "University of British Columbia Okanagan"; "Concordia" ~ "Concordia University". */
export function sameUniversity(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const na = normalizeText(a);
  const nb = normalizeText(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const ta = uniTokens(a);
  const tb = uniTokens(b);
  if (ta.length && tb.length) {
    const sa = new Set(ta);
    const sb = new Set(tb);
    const inter = ta.filter((t) => sb.has(t)).length;
    if (inter === sa.size && inter === sb.size) return true;
  }
  return acronymMatch(a, b) || acronymMatch(b, a);
}

/** Last names must agree; first names agree or one is the other's initial. */
export function namesMatch(a: string, b: string): boolean {
  const ta = normalizeName(a).split(" ").filter(Boolean);
  const tb = normalizeName(b).split(" ").filter(Boolean);
  if (!ta.length || !tb.length) return false;
  if (ta.join(" ") === tb.join(" ")) return true;
  if (ta[ta.length - 1] !== tb[tb.length - 1]) return false;
  const fa = ta[0];
  const fb = tb[0];
  return fa === fb || (fa.length === 1 && fb.startsWith(fa)) || (fb.length === 1 && fa.startsWith(fb));
}

export function professorDedupKey(name: string, university: string): string {
  return `${normalizeName(name)}|${uniTokens(university).join(" ") || normalizeText(university)}`;
}
