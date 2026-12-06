import "server-only";
import { FetchBlockedError, safeFetch } from "./safe-fetch";
import { htmlTitle, htmlToText, looksLikeSoft404 } from "./html";
import { isAllowedByRobots, parseRobots, type RobotsRules } from "./robots";

export type Page =
  | { ok: true; url: string; finalUrl: string; redirected: boolean; status: number; title: string; text: string }
  | { ok: false; url: string; reason: "robots" | "blocked" | "broken" | "soft404" | "unsupported" | "network"; status?: number; message: string };

export type ReadPage = (url: string) => Promise<Page>;

/**
 * Polite page reader for one job (BP §6A.1.4): respects robots.txt, at most one
 * request per second per host (or the site's crawl-delay, capped at 10 s), and
 * goes through the SSRF guard. Logins, paywalls and CAPTCHAs are never bypassed:
 * 401/403/429 count as "blocked".
 */
export function createPageReader(options: { maxBytes?: number; timeoutMs?: number } = {}): ReadPage {
  const robots = new Map<string, Promise<RobotsRules | null>>();
  const nextSlot = new Map<string, number>();

  async function rulesFor(origin: string): Promise<RobotsRules | null> {
    let p = robots.get(origin);
    if (!p) {
      p = safeFetch(`${origin}/robots.txt`, { timeoutMs: 8000, maxBytes: 256 * 1024, accept: "text/plain,*/*" })
        .then((r) => (r.status >= 200 && r.status < 300 ? parseRobots(r.body) : null))
        .catch(() => null);
      robots.set(origin, p);
    }
    return p;
  }

  async function throttle(host: string, delaySeconds: number) {
    const gap = Math.min(Math.max(delaySeconds, 1), 10) * 1000;
    const now = Date.now();
    const slot = Math.max(now, nextSlot.get(host) ?? 0);
    nextSlot.set(host, slot + gap);
    if (slot > now) await new Promise((r) => setTimeout(r, slot - now));
  }

  return async function read(url: string): Promise<Page> {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      return { ok: false, url, reason: "unsupported", message: "Not a valid link." };
    }
    try {
      const rules = await rulesFor(u.origin);
      if (rules && !isAllowedByRobots(rules, u.pathname + u.search)) {
        return { ok: false, url, reason: "robots", message: "The site's robots.txt asks automated tools not to read this page." };
      }
      await throttle(u.host, rules?.crawlDelay ?? 1);
      const res = await safeFetch(url, { maxBytes: options.maxBytes ?? 2 * 1024 * 1024, timeoutMs: options.timeoutMs ?? 20_000 });
      if (res.status === 401 || res.status === 403 || res.status === 429) {
        return { ok: false, url, reason: "blocked", status: res.status, message: "The site refused automated access." };
      }
      if (res.status >= 400 || res.status === 0) return { ok: false, url, reason: "broken", status: res.status, message: `The page returned ${res.status}.` };
      const isHtml = /html|xml/i.test(res.contentType);
      const isText = /^text\/plain/i.test(res.contentType);
      if (!isHtml && !isText) return { ok: false, url, reason: "unsupported", status: res.status, message: "Not a web page (PDFs are read in a later version)." };
      const title = isHtml ? htmlTitle(res.body) : "";
      const text = isHtml ? htmlToText(res.body) : res.body;
      if (looksLikeSoft404(title, text)) return { ok: false, url, reason: "soft404", status: res.status, message: "The page says it was not found." };
      // The homepage served instead of a deep link is a soft 404 too.
      const final = new URL(res.finalUrl);
      if (u.pathname.length > 1 && (final.pathname === "/" || final.pathname === "") && res.redirects.length) {
        return { ok: false, url, reason: "soft404", status: res.status, message: "The link now redirects to the site's homepage." };
      }
      return { ok: true, url, finalUrl: res.finalUrl, redirected: res.redirects.length > 0, status: res.status, title, text };
    } catch (error) {
      if (error instanceof FetchBlockedError) return { ok: false, url, reason: "blocked", message: error.message };
      const msg = (error as Error).message === "timeout" ? "The site took too long to answer." : "The site could not be reached.";
      return { ok: false, url, reason: "network", message: msg };
    }
  };
}
