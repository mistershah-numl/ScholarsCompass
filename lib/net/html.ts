/**
 * Minimal, dependency-free HTML → text for evidence matching and extraction.
 * Scripts, styles and hidden template content are dropped; block elements
 * become line breaks; entities are decoded.
 */

const NAMED: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  eacute: "é",
  egrave: "è",
  ecirc: "ê",
  agrave: "à",
  acirc: "â",
  ccedil: "ç",
  ocirc: "ô",
  icirc: "î",
  uuml: "ü",
  ouml: "ö",
  auml: "ä",
  szlig: "ß",
  euro: "€",
  pound: "£",
  copy: "©",
  reg: "®",
  deg: "°",
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return NAMED[e.toLowerCase()] ?? m;
  });
}

export function htmlTitle(html: string): string {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return m ? decodeEntities(m[1]).replace(/\s+/g, " ").trim() : "";
}

export function htmlToText(html: string): string {
  let s = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|template|iframe|head)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/?(p|div|section|article|header|footer|main|aside|nav|li|ul|ol|tr|table|h[1-6]|dt|dd|dl|blockquote|pre|form|fieldset)\b[^>]*>/gi, "\n")
    .replace(/<(td|th)\b[^>]*>/gi, " | ")
    .replace(/<[^>]+>/g, " ");
  s = decodeEntities(s);
  return s
    .split("\n")
    .map((line) => line.replace(/[ \t\f\v ]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

/** Whitespace- and case-insensitive containment, for checking that a quote really is on the page. */
export function normalizeForMatch(s: string): string {
  return s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

export function textContains(haystack: string, needle: string): boolean {
  const n = normalizeForMatch(needle);
  return n.length > 0 && normalizeForMatch(haystack).includes(n);
}

/** Soft-404 heuristics (SPEC §F.4). */
export function looksLikeSoft404(title: string, text: string): boolean {
  const head = normalizeForMatch(`${title} ${text.slice(0, 600)}`);
  return /\b(page not found|404 not found|error 404|page (cannot|could not|can't) be found|page introuvable|seite nicht gefunden|no longer available)\b/.test(head);
}

export type PageLink = { href: string; text: string };

/** Absolute http(s) links with their visible text (first `limit`, deduplicated). */
export function htmlLinks(html: string, baseUrl: string, limit = 400): PageLink[] {
  const out = new Map<string, PageLink>();
  const re = /<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) && out.size < limit) {
    const raw = decodeEntities((m[1] ?? m[2] ?? m[3] ?? "").trim());
    if (!raw || /^(javascript|data|tel):/i.test(raw)) continue;
    let href: string;
    try {
      const u = new URL(raw, baseUrl);
      if (u.protocol !== "http:" && u.protocol !== "https:" && u.protocol !== "mailto:") continue;
      u.hash = "";
      href = u.toString();
    } catch {
      continue;
    }
    if (out.has(href)) continue;
    const text = decodeEntities(m[4].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim().slice(0, 200);
    out.set(href, { href, text });
  }
  return [...out.values()];
}

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;

/**
 * Email addresses exactly as written on the page: in the visible text or in
 * mailto: links. Spelling, dots and capitalisation are preserved (BP §6A.1.6);
 * obfuscated forms ("name [at] uni") are not decoded, because that would be a guess.
 */
export function pageEmails(text: string, links: PageLink[]): string[] {
  const found = new Set<string>();
  for (const m of text.matchAll(EMAIL_RE)) found.add(m[0].replace(/\.$/, ""));
  for (const l of links) {
    if (!l.href.toLowerCase().startsWith("mailto:")) continue;
    const addr = decodeURIComponent(l.href.slice(7).split("?")[0]).trim();
    if (new RegExp(`^${EMAIL_RE.source}$`).test(addr)) found.add(addr);
  }
  return [...found].slice(0, 200);
}

/** Signs that a page needs JavaScript to show its content. */
export function looksJsRendered(html: string, text: string): boolean {
  if (text.length > 1500) return false;
  return (
    /enable javascript|requires javascript|javascript is (disabled|required)|activer javascript/i.test(text) ||
    /<div[^>]+id=["'](root|app|__next|__nuxt)["'][^>]*>\s*<\/div>/i.test(html) ||
    text.length < 300
  );
}
