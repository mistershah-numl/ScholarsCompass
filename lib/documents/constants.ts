/** Documents library (SPEC §J). Dependency-free: safe in client components. */

export const DOC_CATEGORIES = [
  "cv",
  "transcript",
  "degree",
  "language_test",
  "recommendation",
  "statement",
  "research_proposal",
  "publication",
  "writing_sample",
  "portfolio",
  "id_document",
  "other",
] as const;
export type DocCategory = (typeof DOC_CATEGORIES)[number];
export const DOC_CATEGORY_LABELS: Record<DocCategory, string> = {
  cv: "CV or resume",
  transcript: "Transcript",
  degree: "Degree certificate",
  language_test: "Language test result",
  recommendation: "Recommendation letter",
  statement: "Statement of purpose or personal statement",
  research_proposal: "Research proposal",
  publication: "Publication",
  writing_sample: "Writing sample",
  portfolio: "Portfolio",
  id_document: "Passport or ID",
  other: "Other",
};

export const DOC_STATUSES = ["queued", "extracting", "ocr", "ready", "failed"] as const;
export type DocStatus = (typeof DOC_STATUSES)[number];
export const DOC_STATUS_LABELS: Record<DocStatus, string> = { queued: "Queued", extracting: "Extracting text", ocr: "Reading the scan (OCR)", ready: "Ready", failed: "Failed" };

export const DOC_KINDS = ["pdf", "docx", "text", "image"] as const;
export type DocKind = (typeof DOC_KINDS)[number];

/** Accepted extensions, for the file picker. The content is checked by magic bytes on the server. */
export const DOC_ACCEPT = ".pdf,.docx,.txt,.md,.tex,.png,.jpg,.jpeg,.webp";

/** SPEC §J.2: fewer characters than this per page on average means a scan. */
export const SCAN_CHARS_PER_PAGE = 200;
export const DEFAULT_MAX_FILE_MB = 20;
export const DEFAULT_QUOTA_MB = 250;

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}
