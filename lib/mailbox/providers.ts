import { htmlToText } from "@/lib/net/html";
import { lowerEmail, parseAddress, parseAddressList, type Address, type MailMessage } from "./parse";
import type { MailProvider } from "./constants";

/**
 * Read-only clients for Gmail (gmail.readonly) and Microsoft Graph (Mail.Read)
 * (BP §6A.3). They only list sent mail and read threads; nothing is ever sent,
 * moved or marked. Fixed API hosts, so they use fetch directly (DECISIONS #70).
 */

export interface MailApi {
  /** Thread ids of sent mail since a date, one page at a time. */
  listSent(input: { since: Date; keywords: string[]; domains: string[]; pageToken: string | null }): Promise<{ threadIds: string[]; next: string | null }>;
  getThread(threadId: string): Promise<MailMessage[]>;
}

export class MailAuthError extends Error {
  constructor(message = "The mailbox refused access. Reconnect it in Settings.") {
    super(message);
    this.name = "MailAuthError";
  }
}

export class MailApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "MailApiError";
  }
}

type Fetch = typeof fetch;
const TIMEOUT_MS = 30_000;

async function getJson<T>(fetchImpl: Fetch, url: string, token: string, headers: Record<string, string> = {}): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetchImpl(url, { headers: { authorization: `Bearer ${token}`, accept: "application/json", ...headers }, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
    if (res.status === 401 || res.status === 403) throw new MailAuthError();
    if (res.status === 429 || res.status >= 500) {
      if (attempt === 0) {
        const wait = Math.min(10, Number(res.headers.get("retry-after")) || 2);
        await new Promise((r) => setTimeout(r, wait * 1000));
        continue;
      }
    }
    if (!res.ok) throw new MailApiError(`Mail API error ${res.status}`, res.status);
    return (await res.json()) as T;
  }
  throw new MailApiError("Mail API is busy. Try again later.", 429);
}

// --- Gmail ---------------------------------------------------------------------------------------------

export type GmailPart = { mimeType?: string; filename?: string; headers?: { name: string; value: string }[]; body?: { data?: string; size?: number }; parts?: GmailPart[] };
export type GmailMessage = { id: string; threadId: string; labelIds?: string[]; internalDate?: string; payload?: GmailPart };

function gmailBody(part: GmailPart | undefined, mime: string): string | null {
  if (!part) return null;
  if (part.mimeType === mime && !part.filename && part.body?.data) return Buffer.from(part.body.data, "base64url").toString("utf8");
  for (const p of part.parts ?? []) {
    const found = gmailBody(p, mime);
    if (found !== null) return found;
  }
  return null;
}

export function parseGmailMessage(m: GmailMessage, ownerEmail: string): MailMessage {
  const headers: Record<string, string> = {};
  for (const h of m.payload?.headers ?? []) headers[h.name.toLowerCase()] = h.value;
  const plain = gmailBody(m.payload, "text/plain");
  const html = plain === null ? gmailBody(m.payload, "text/html") : null;
  const from = parseAddress(headers.from ?? "") ?? { name: null, email: "" };
  const date = m.internalDate ? new Date(Number(m.internalDate)) : new Date(headers.date ?? 0);
  return {
    id: m.id,
    threadId: m.threadId,
    from,
    to: parseAddressList(headers.to),
    cc: parseAddressList(headers.cc),
    date,
    subject: headers.subject ?? "",
    text: plain ?? (html ? htmlToText(html) : ""),
    headers,
    sent: (m.labelIds ?? []).includes("SENT") || lowerEmail(from.email) === lowerEmail(ownerEmail),
  };
}

const gmailTerm = (k: string) => (/\s/.test(k) ? `"${k.replace(/"/g, "")}"` : k.replace(/[{}()"]/g, ""));

export function gmailQuery(since: Date, keywords: string[], domains: string[]): string {
  const d = since.toISOString().slice(0, 10).replace(/-/g, "/");
  const terms = [...keywords.map(gmailTerm), ...domains.map((x) => `to:${x.replace(/[^a-z0-9.-]/gi, "")}`)].filter(Boolean);
  return `in:sent after:${d}${terms.length ? ` {${terms.join(" ")}}` : ""}`;
}

export function createGmailApi(token: () => Promise<string>, ownerEmail: string, fetchImpl: Fetch = fetch): MailApi {
  const base = "https://gmail.googleapis.com/gmail/v1/users/me";
  return {
    async listSent({ since, keywords, domains, pageToken }) {
      const url = new URL(`${base}/messages`);
      url.searchParams.set("q", gmailQuery(since, keywords, domains));
      url.searchParams.set("maxResults", "100");
      if (pageToken) url.searchParams.set("pageToken", pageToken);
      const r = await getJson<{ messages?: { id: string; threadId: string }[]; nextPageToken?: string }>(fetchImpl, url.toString(), await token());
      return { threadIds: [...new Set((r.messages ?? []).map((m) => m.threadId))], next: r.nextPageToken ?? null };
    },
    async getThread(threadId) {
      const r = await getJson<{ messages?: GmailMessage[] }>(fetchImpl, `${base}/threads/${encodeURIComponent(threadId)}?format=full`, await token());
      return (r.messages ?? []).map((m) => parseGmailMessage(m, ownerEmail));
    },
  };
}

// --- Microsoft Graph -------------------------------------------------------------------------------------

type GraphAddress = { emailAddress?: { name?: string; address?: string } };
export type GraphMessage = {
  id: string;
  conversationId: string;
  subject?: string | null;
  from?: GraphAddress | null;
  toRecipients?: GraphAddress[];
  ccRecipients?: GraphAddress[];
  sentDateTime?: string | null;
  receivedDateTime?: string | null;
  body?: { contentType?: string; content?: string };
  internetMessageHeaders?: { name: string; value: string }[] | null;
  isDraft?: boolean;
};

const graphAddr = (a: GraphAddress | null | undefined): Address | null => (a?.emailAddress?.address ? { name: a.emailAddress.name?.trim() || null, email: a.emailAddress.address } : null);

export function parseGraphMessage(m: GraphMessage, ownerEmail: string): MailMessage {
  const headers: Record<string, string> = {};
  for (const h of m.internetMessageHeaders ?? []) headers[h.name.toLowerCase()] = h.value;
  const from = graphAddr(m.from) ?? { name: null, email: "" };
  const content = m.body?.content ?? "";
  return {
    id: m.id,
    threadId: m.conversationId,
    from,
    to: (m.toRecipients ?? []).map(graphAddr).filter((a): a is Address => a !== null),
    cc: (m.ccRecipients ?? []).map(graphAddr).filter((a): a is Address => a !== null),
    date: new Date(m.sentDateTime ?? m.receivedDateTime ?? 0),
    subject: m.subject ?? "",
    text: m.body?.contentType?.toLowerCase() === "html" ? htmlToText(content) : content,
    headers,
    sent: lowerEmail(from.email) === lowerEmail(ownerEmail),
  };
}

const GRAPH = "https://graph.microsoft.com/v1.0";
const GRAPH_SELECT = "id,conversationId,subject,from,toRecipients,ccRecipients,sentDateTime,receivedDateTime,body,internetMessageHeaders,isDraft";

export function createGraphApi(token: () => Promise<string>, ownerEmail: string, fetchImpl: Fetch = fetch): MailApi {
  return {
    async listSent({ since, pageToken }) {
      // nextLink is a full URL; only follow it on the Graph host.
      const url =
        pageToken && pageToken.startsWith(`${GRAPH}/`)
          ? pageToken
          : `${GRAPH}/me/mailFolders/sentitems/messages?$filter=${encodeURIComponent(`sentDateTime ge ${since.toISOString()}`)}&$select=id,conversationId&$top=100`;
      const r = await getJson<{ value?: { id: string; conversationId: string }[]; "@odata.nextLink"?: string }>(fetchImpl, url, await token());
      return { threadIds: [...new Set((r.value ?? []).map((m) => m.conversationId))], next: r["@odata.nextLink"] ?? null };
    },
    async getThread(conversationId) {
      const filter = encodeURIComponent(`conversationId eq '${conversationId.replace(/'/g, "''")}'`);
      const r = await getJson<{ value?: GraphMessage[] }>(fetchImpl, `${GRAPH}/me/messages?$filter=${filter}&$select=${GRAPH_SELECT}&$top=100`, await token(), {
        prefer: 'outlook.body-content-type="text"',
      });
      return (r.value ?? []).filter((m) => !m.isDraft).map((m) => parseGraphMessage(m, ownerEmail));
    },
  };
}

export function createMailApi(provider: MailProvider, token: () => Promise<string>, ownerEmail: string, fetchImpl?: Fetch): MailApi {
  return provider === "gmail" ? createGmailApi(token, ownerEmail, fetchImpl) : createGraphApi(token, ownerEmail, fetchImpl);
}

/** The account's address, read right after the OAuth exchange. */
export async function fetchAccountEmail(provider: MailProvider, accessToken: string, fetchImpl: Fetch = fetch): Promise<string> {
  if (provider === "gmail") {
    const r = await getJson<{ emailAddress?: string }>(fetchImpl, "https://gmail.googleapis.com/gmail/v1/users/me/profile", accessToken);
    if (!r.emailAddress) throw new MailApiError("Gmail did not return the account address.", 500);
    return r.emailAddress;
  }
  const r = await getJson<{ mail?: string | null; userPrincipalName?: string }>(fetchImpl, `${GRAPH}/me?$select=mail,userPrincipalName`, accessToken);
  const email = r.mail || r.userPrincipalName;
  if (!email) throw new MailApiError("Microsoft did not return the account address.", 500);
  return email;
}
