import { SPAM_WORDS } from "./constants";

/** Client-safe helpers for the email composer (SPEC §G.6). */

export function wordCount(text: string): number {
  return text.trim() ? text.trim().split(/\s+/).length : 0;
}

export function spamHints(text: string): string[] {
  const t = text.toLowerCase();
  return SPAM_WORDS.filter((w) => t.includes(w));
}

/** mailto: link with subject and body; null when it would be too long for mail clients (step 4 falls back to copy). */
export function mailtoLink(to: string, subject: string, body: string): string | null {
  const href = `mailto:${encodeURIComponent(to).replace(/%40/g, "@")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  return href.length > 1800 ? null : href;
}
