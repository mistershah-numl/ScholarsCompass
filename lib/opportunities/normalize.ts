/**
 * Normalised keys for deduplication (SPEC §F.5): lower-cased title without
 * punctuation + institution (or provider) + type + intake year; and the official
 * URL's host and path.
 */

export function normalizeText(value: string | null | undefined): string {
  return (value ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function dedupKey(input: { title: string; institution?: string | null; provider?: string | null; universityId?: string | null; type: string; intakeYear?: number | null }): string {
  const who = input.universityId ? `u:${input.universityId}` : normalizeText(input.institution || input.provider || "");
  return [normalizeText(input.title), who, input.type, input.intakeYear ?? ""].join("|");
}

/** host + path, lower-cased host, no "www.", no trailing slash, no query or fragment. */
export function urlKey(url: string): string {
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    const path = decodeURIComponent(u.pathname).replace(/\/+$/, "").replace(/\/index\.(html?|php|aspx?)$/i, "");
    return `${host}${path}`;
  } catch {
    return url.trim().toLowerCase();
  }
}

export function isHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}
