import { isCountryCode } from "@/lib/profile/reference";

/**
 * Pure helpers for reading imported mail (BP §6A.3). No I/O: the provider
 * clients normalise Gmail and Graph messages into `MailMessage`, and these
 * functions decide what is outreach and what each reply says.
 */

export type Address = { name: string | null; email: string };

export type MailMessage = {
  id: string;
  threadId: string;
  from: Address;
  to: Address[];
  cc: Address[];
  date: Date;
  subject: string;
  /** Plain text; HTML is converted by the provider client. */
  text: string;
  /** Lower-cased header names. */
  headers: Record<string, string>;
  /** Sent by the mailbox owner. */
  sent: boolean;
};

const EMAIL_RE = /[A-Z0-9._%+'-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;

/** `"Name" <a@b.c>` or `a@b.c`. Returns null when there is no address. */
export function parseAddress(raw: string): Address | null {
  const s = raw.trim();
  const angle = s.match(/^(.*?)<([^>]+)>\s*$/);
  if (angle) {
    const email = angle[2].trim();
    if (!EMAIL_RE.test(email)) return null;
    const name = angle[1].trim().replace(/^"|"$/g, "").trim();
    return { name: name || null, email };
  }
  const m = s.match(EMAIL_RE);
  return m ? { name: null, email: m[0] } : null;
}

/** Split an address header on commas that are not inside quotes or angle brackets. */
export function parseAddressList(raw: string | undefined | null): Address[] {
  if (!raw) return [];
  const parts: string[] = [];
  let cur = "";
  let quoted = false;
  let angle = 0;
  for (const ch of raw) {
    if (ch === '"') quoted = !quoted;
    if (ch === "<") angle++;
    if (ch === ">") angle = Math.max(0, angle - 1);
    if (ch === "," && !quoted && angle === 0) {
      parts.push(cur);
      cur = "";
    } else cur += ch;
  }
  parts.push(cur);
  return parts.map(parseAddress).filter((a): a is Address => a !== null);
}

export const lowerEmail = (e: string) => e.trim().toLowerCase();
export const domainOf = (email: string) => lowerEmail(email).split("@")[1] ?? "";

const SECOND_LEVEL = new Set(["ac", "edu", "co", "gov", "org", "net", "com"]);

/** The registrable part of a domain: `cs.mcgill.ca` → `mcgill.ca`, `ox.ac.uk` stays `ox.ac.uk`. */
export function registrableDomain(domain: string): string {
  const labels = domain.toLowerCase().replace(/\.$/, "").split(".").filter(Boolean);
  if (labels.length <= 2) return labels.join(".");
  const tld = labels[labels.length - 1];
  const sld = labels[labels.length - 2];
  const take = tld.length === 2 && SECOND_LEVEL.has(sld) ? 3 : 2;
  return labels.slice(-take).join(".");
}

export function sameOrganisation(a: string, b: string): boolean {
  return registrableDomain(a) === registrableDomain(b);
}

/** University-looking domains; the user can add more in their scan settings. */
export function isAcademicDomain(domain: string, extra: string[] = []): boolean {
  const d = domain.toLowerCase();
  if (extra.some((x) => d === x.toLowerCase() || d.endsWith(`.${x.toLowerCase()}`))) return true;
  if (/(^|\.)(gmail|googlemail|outlook|hotmail|live|yahoo|icloud|me|proton|protonmail|aol|gmx|mail|yandex|qq|163)\.[a-z.]+$/.test(d)) return false;
  return (
    /\.edu$/.test(d) ||
    /\.(edu|ac)\.[a-z]{2}$/.test(d) ||
    /(^|[.-])(uni|univ|universit[a-z]*|university|college|polytechnique|polimi|polito|epfl|ethz|kth|tu-[a-z]+|inrs|etsmtl|uq[a-z]{1,3})([.-]|$)/.test(d)
  );
}

/** Country from the domain only when it is unambiguous (ccTLD, or .edu for the US). */
export function countryFromDomain(domain: string): string | null {
  const labels = domain.toLowerCase().split(".");
  const tld = labels[labels.length - 1];
  if (tld === "edu") return "US";
  if (tld === "uk") return "GB";
  const code = tld.toUpperCase();
  return tld.length === 2 && isCountryCode(code) ? code : null;
}

/** Cut quoted earlier messages from a reply ("On … wrote:", "-----Original Message-----", `>` lines). */
export function stripQuoted(text: string): string {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const next = `${l} ${lines[i + 1] ?? ""}`;
    if (/^\s*-{2,}\s*(original message|message d'origine|ursprüngliche nachricht)\s*-{2,}/i.test(l)) break;
    if (/^\s*(on|le|am)\s.+(wrote|a écrit|schrieb)\s*:\s*$/i.test(l) || /^\s*(on|le|am)\s.+(wrote|a écrit|schrieb)\s*:\s*$/i.test(next.trim())) break;
    if (/^\s*from:\s.+/i.test(l) && /^\s*(sent|date|envoyé)\s*:/i.test(lines[i + 1] ?? "")) break;
    if (/^\s*_{5,}\s*$/.test(l) && /^\s*from:/i.test(lines[i + 1] ?? "")) break;
    if (/^\s*>/.test(l)) continue;
    out.push(l);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

const CLOSINGS = /^\s*(best( regards| wishes)?|kind regards|warm regards|regards|sincerely( yours)?|yours sincerely|yours faithfully|many thanks|thanks( again)?|thank you( for your time( and consideration)?)?|respectfully|cordialement|bien à vous|mit freundlichen grüßen|cheers)[,.!]?\s*$/i;

/**
 * Remove the signature: everything after a `-- ` delimiter, or after the closing line
 * and the name line that follows it. The greeting and the message itself are kept.
 */
export function stripSignature(text: string): string {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const dash = lines.findIndex((l) => /^--\s?$/.test(l));
  const cut = dash >= 0 ? lines.slice(0, dash) : lines;
  // The last closing line in the bottom part of the message.
  let closing = -1;
  for (let i = cut.length - 1; i >= Math.max(0, Math.floor(cut.length / 3)); i--) {
    if (CLOSINGS.test(cut[i])) {
      closing = i;
      break;
    }
  }
  if (closing < 0) return cut.join("\n").trim();
  let end = closing + 1;
  while (end < cut.length && !cut[end].trim()) end++;
  // Keep the sender's name line, drop titles, phone numbers and links under it.
  const keep = end < cut.length && cut[end].trim().length <= 60 ? end + 1 : closing + 1;
  return cut.slice(0, keep).join("\n").trim();
}

/** "Dear Prof. Jane Doe," → "Jane Doe" (used when the To header has no name). */
export function salutationName(text: string): string | null {
  // The greeting is matched without case; the name must be capitalised.
  const g = text.match(/^\s*(?:dear|hello|hi|greetings|bonjour|cher|chère|sehr geehrte[rs]?|estimado|estimada)\s+(.*)$/imu);
  if (!g) return null;
  const rest = g[1].replace(/^(?:(?:prof(?:essor)?|dr|mr|ms|mrs|herr|frau|madame|monsieur|m)\.?\s+)+/i, "");
  const m = rest.match(/^([A-ZÀ-ÖØ-Þ][\p{L}'’.-]*(?:\s+[A-ZÀ-ÖØ-Þ][\p{L}'’.-]*){0,3})\s*[,:!]/u);
  return m ? m[1].replace(/\.$/, "").trim() : null;
}

/** A display name from the header, unless it is just the address again. */
export function cleanName(name: string | null, email: string): string | null {
  if (!name) return null;
  const n = name.replace(/\s*\(.*?\)\s*/g, " ").replace(/\s+/g, " ").trim();
  if (!n || n.includes("@") || n.toLowerCase() === email.toLowerCase()) return null;
  // "Doe, Jane" → "Jane Doe"
  const comma = n.match(/^([^,]+),\s*([^,]+)$/);
  return comma ? `${comma[2]} ${comma[1]}` : n;
}

export function keywordHit(text: string, keywords: string[]): string | null {
  const t = text.toLowerCase();
  for (const k of keywords) {
    const kw = k.toLowerCase().trim();
    if (!kw) continue;
    const re = new RegExp(`(^|[^\\p{L}\\p{N}])${kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}\\p{N}])`, "u");
    if (re.test(t)) return k;
  }
  return null;
}

export const flatten = (text: string) => text.replace(/\s+/g, " ").trim();

/** The sentence of `flat` (already flattened) around `index`, kept short. Always a literal substring. */
export function sentenceAt(flat: string, index: number): string {
  const i = Math.min(Math.max(0, flat.length - 1), Math.max(0, index));
  const startCut = Math.max(flat.lastIndexOf(". ", i), flat.lastIndexOf("! ", i), flat.lastIndexOf("? ", i));
  const start = startCut >= 0 && startCut < i ? startCut + 2 : 0;
  const ends = [". ", "! ", "? "].map((p) => flat.indexOf(p, i)).filter((x) => x >= 0);
  const end = ends.length ? Math.min(...ends) + 1 : flat.length;
  return flat.slice(start, Math.min(end, start + 300)).trim();
}
