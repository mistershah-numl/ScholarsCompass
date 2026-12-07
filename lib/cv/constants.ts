/** CV system and statements (SPEC §L). Dependency-free. */

export const CV_TEMPLATES = ["academic", "modern", "compact"] as const;
export type CvTemplate = (typeof CV_TEMPLATES)[number];
export const CV_TEMPLATE_LABELS: Record<CvTemplate, string> = { academic: "Academic classic", modern: "Modern one-column", compact: "Compact two-page" };

export const COMPILE_STATUSES = ["pending", "compiling", "ok", "failed", "unavailable"] as const;
export type CompileStatus = (typeof COMPILE_STATUSES)[number];
export const COMPILE_STATUS_LABELS: Record<CompileStatus, string> = { pending: "Waiting to compile", compiling: "Compiling", ok: "Compiled", failed: "Failed to compile", unavailable: "Not compiled" };

export const EMPHASES = ["research", "industry", "teaching"] as const;
export type Emphasis = (typeof EMPHASES)[number];

export const STATEMENT_TYPES = ["sop", "research", "personal", "cover_letter", "proposal_outline"] as const;
export type StatementType = (typeof STATEMENT_TYPES)[number];
export const STATEMENT_TYPE_LABELS: Record<StatementType, string> = {
  sop: "Statement of purpose",
  research: "Research statement",
  personal: "Personal statement",
  cover_letter: "Cover letter",
  proposal_outline: "Research proposal outline",
};

export const LATEX_ENGINES = ["pdflatex", "xelatex", "lualatex"] as const;
export type LatexEngine = (typeof LATEX_ENGINES)[number];

/** SPEC §L.2: an uploaded LaTeX zip. */
export const LATEX_UPLOAD_MAX_BYTES = 10 * 1024 * 1024;
export const LATEX_UPLOAD_MAX_FILES = 100;
export const MAX_REPAIR_ATTEMPTS = 3;

/** A CV source: text files inline, binary assets (images, fonts) in object storage. */
export type CvFile = { text: string } | { key: string; size: number };
export type CvSource = { main: string; engine: LatexEngine; files: Record<string, CvFile> };

export type ReadableError = { line: number | null; file: string | null; message: string; hint: string };

export function countWords(text: string): number {
  const t = text.replace(/[#*_>`~-]+/g, " ").trim();
  return t ? t.split(/\s+/).length : 0;
}
