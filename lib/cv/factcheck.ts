/**
 * Fact check for tailored CVs and statements (SPEC §L.3): every number, year,
 * percentage, grade, URL and email in the output must appear in the sources
 * (base CV, profile, projects, selected documents). Anything else is flagged for
 * the user. Deterministic and cheap; it cannot catch rewritten prose, which the
 * prompt forbids, but it catches invented metrics, dates and grades.
 */

/** Plain text from LaTeX: commands dropped, arguments kept. */
export function latexToPlain(src: string): string {
  return src
    .replace(/(^|[^\\])%.*$/gm, "$1")
    .replace(/\\begin\{document\}/, "\n")
    .replace(/\\(?:documentclass|usepackage|definecolor|newcommand|setlist|setlength|renewcommand)(?:\[[^\]]*\])?(?:\{[^}]*\})*/g, " ")
    .replace(/\\href\{[^}]*\}/g, " ")
    .replace(/\\[a-zA-Z@]+\*?(?:\[[^\]]*\])?/g, " ")
    .replace(/\\[\\&%$#_{}]/g, (m) => m.slice(1))
    .replace(/[{}]/g, " ")
    .replace(/[ \t]+/g, " ");
}

export type Claim = { text: string; kind: "number" | "year" | "percent" | "url" | "email" | "grade" };

const PATTERNS: { kind: Claim["kind"]; re: RegExp }[] = [
  { kind: "email", re: /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi },
  { kind: "url", re: /https?:\/\/[^\s)}\]]+/gi },
  { kind: "percent", re: /\b\d+(?:\.\d+)?\s?%/g },
  { kind: "grade", re: /\b\d(?:\.\d{1,2})?\s?\/\s?\d+(?:\.\d+)?\b/g },
  { kind: "year", re: /\b(?:19|20)\d{2}\b/g },
  { kind: "number", re: /\b\d+(?:[.,]\d+)*(?:\s?(?:k|K|M|x|×))?\b/g },
];

export function claimsIn(text: string): Claim[] {
  const out = new Map<string, Claim>();
  let rest = text;
  for (const { kind, re } of PATTERNS) {
    rest = rest.replace(re, (m) => {
      const key = norm(m);
      if (!out.has(key) && !(kind === "number" && /^\d$/.test(key))) out.set(key, { text: m.trim(), kind });
      return " ";
    });
  }
  return [...out.values()];
}

function norm(s: string): string {
  return s.toLowerCase().replace(/\s+/g, "").replace(/,/g, "").replace(/\/$/, "").replace(/×/g, "x");
}

/** Claims in `output` that appear nowhere in `sources`. */
export function unsupportedClaims(output: string, sources: string[]): Claim[] {
  const corpus = norm(sources.join(" \n "));
  const corpusNumbers = new Set(claimsIn(sources.join(" \n ")).map((c) => norm(c.text)));
  return claimsIn(output).filter((c) => {
    const k = norm(c.text);
    if (corpusNumbers.has(k)) return false;
    return !corpus.includes(k);
  });
}
