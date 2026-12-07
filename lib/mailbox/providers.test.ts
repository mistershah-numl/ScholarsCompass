import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MailAuthError, createGmailApi, createGraphApi, fetchAccountEmail, gmailQuery, parseGraphMessage, type GmailMessage, type GraphMessage } from "./providers";

const read = (n: string) => JSON.parse(readFileSync(join(process.cwd(), "tests/fixtures/mailbox", n), "utf8"));
const gmail = read("gmail.json") as { account: string; pages: unknown[]; threads: Record<string, { messages: GmailMessage[] }> };
const graph = read("graph.json") as { account: string; sent: unknown; conversation: { value: GraphMessage[] } };

function fakeFetch(route: (url: URL, init?: RequestInit) => { status?: number; body: unknown }) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const impl = (async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push({ url: url.toString(), headers: (init?.headers ?? {}) as Record<string, string> });
    const r = route(url, init);
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { impl, calls };
}

describe("gmail", () => {
  it("builds a sent-mail query", () => {
    expect(gmailQuery(new Date("2025-06-01T00:00:00Z"), ["PhD", "Master by Research"], ["mila.quebec"])).toBe('in:sent after:2025/06/01 {PhD "Master by Research" to:mila.quebec}');
  });

  it("lists sent threads page by page and reads a thread", async () => {
    const f = fakeFetch((url) => {
      if (url.pathname.endsWith("/messages")) return { body: url.searchParams.get("pageToken") === "page-2" ? gmail.pages[1] : gmail.pages[0] };
      const id = decodeURIComponent(url.pathname.split("/").pop()!);
      return { body: gmail.threads[id] };
    });
    const api = createGmailApi(async () => "tok", gmail.account, f.impl);
    const p1 = await api.listSent({ since: new Date("2025-06-01"), keywords: ["PhD"], domains: [], pageToken: null });
    expect(p1).toEqual({ threadIds: ["t-doe", "t-tremblay", "t-lee"], next: "page-2" });
    const p2 = await api.listSent({ since: new Date("2025-06-01"), keywords: ["PhD"], domains: [], pageToken: "page-2" });
    expect(p2.threadIds).toEqual(["t-osei", "t-ivanova", "t-friend"]);
    expect(p2.next).toBeNull();
    const msgs = await api.getThread("t-doe");
    expect(msgs).toHaveLength(2);
    expect(msgs[0].sent).toBe(true);
    expect(msgs[0].text).toContain("intrusion detection");
    expect(msgs[0].text).not.toContain("ignored");
    expect(msgs[1].sent).toBe(false);
    expect(f.calls[0].headers.authorization).toBe("Bearer tok");
  });

  it("turns 401 into an auth error", async () => {
    const f = fakeFetch(() => ({ status: 401, body: {} }));
    await expect(createGmailApi(async () => "x", gmail.account, f.impl).getThread("t")).rejects.toBeInstanceOf(MailAuthError);
  });

  it("reads the account address", async () => {
    const f = fakeFetch(() => ({ body: { emailAddress: gmail.account } }));
    expect(await fetchAccountEmail("gmail", "tok", f.impl)).toBe(gmail.account);
  });
});

describe("graph", () => {
  it("parses HTML bodies and owner mail", () => {
    const [sent, reply] = graph.conversation.value.map((m) => parseGraphMessage(m, graph.account));
    expect(sent.sent).toBe(true);
    expect(sent.to[0]).toEqual({ name: "Ana Ruiz", email: "ana.ruiz@univ-lacroix.fr" });
    expect(reply.sent).toBe(false);
    expect(reply.text).toContain("My funding is still pending.");
    expect(reply.text).not.toContain("<div>");
  });

  it("lists sent items, skips drafts, and only follows nextLink on the Graph host", async () => {
    const f = fakeFetch((url) => (url.pathname.includes("sentitems") ? { body: { ...(graph.sent as object), "@odata.nextLink": "https://evil.example/steal" } } : { body: graph.conversation }));
    const api = createGraphApi(async () => "tok", graph.account, f.impl);
    const page = await api.listSent({ since: new Date("2025-06-01T00:00:00Z"), keywords: [], domains: [], pageToken: null });
    expect(page.threadIds).toEqual(["conv-ruiz"]);
    await api.listSent({ since: new Date("2025-06-01T00:00:00Z"), keywords: [], domains: [], pageToken: page.next });
    expect(f.calls[1].url.startsWith("https://graph.microsoft.com/v1.0/me/mailFolders/sentitems/messages")).toBe(true);
    const msgs = await api.getThread("conv-ruiz");
    expect(msgs.map((m) => m.id)).toEqual(["g1", "g2"]);
    expect(f.calls[2].headers.prefer).toContain("text");
  });
});
