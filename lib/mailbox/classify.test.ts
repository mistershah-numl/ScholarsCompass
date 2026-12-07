import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { analyzeThread, classifyReplyRules, recommendFollowUp, statusForOutcome } from "./classify";
import { DEFAULT_SCAN_KEYWORDS } from "./constants";
import { parseGmailMessage, type GmailMessage } from "./providers";

const gmail = JSON.parse(readFileSync(join(process.cwd(), "tests/fixtures/mailbox/gmail.json"), "utf8")) as { account: string; threads: Record<string, { messages: GmailMessage[] }> };
const thread = (id: string) => gmail.threads[id].messages.map((m) => parseGmailMessage(m, gmail.account));
const opts = { keywords: DEFAULT_SCAN_KEYWORDS, domains: [], since: new Date("2025-06-01T00:00:00Z") };
const NOW = new Date("2026-06-01T12:00:00Z");
const DAY = 86_400_000;

describe("reply rules", () => {
  it.each([
    ["Unfortunately I am not taking new students this year.", "declined"],
    ["Sorry, there is no funding for new positions.", "declined"],
    ["I'd be happy to have a call next week.", "meeting_offered"],
    ["Could we schedule a Zoom meeting on Tuesday?", "meeting_offered"],
    ["Please send me your CV and transcripts.", "positive"],
    ["I encourage you to apply through the department.", "positive"],
    ["I will get back to you after the grant decision.", "on_hold"],
    ["Thanks for your email.", "replied"],
  ])("%s → %s", (text, outcome) => {
    const r = classifyReplyRules(text);
    expect(r.outcome).toBe(outcome);
    expect(text.replace(/\s+/g, " ")).toContain(r.quote);
  });

  it("does not read the quoted original", () => {
    expect(classifyReplyRules("Thanks.\n\nOn Mon, Alex wrote:\n> please send me your CV").outcome).toBe("replied");
  });
});

describe("analyzeThread (Gmail fixture)", () => {
  it("finds a meeting offer with the recipient's name and country", () => {
    const [f] = analyzeThread(thread("t-doe"), opts);
    expect(f.recipient.email).toBe("jane.doe@cs.northfield.edu");
    expect(f.recipientName).toBe("Jane Doe");
    expect(f.country).toBe("US");
    expect(f.outcome).toBe("meeting_offered");
    expect(f.outcomeQuote).toBe("I would be happy to have a call next week.");
    expect(f.body).not.toContain("+1 555 0100");
    expect(f.body).toContain("Best regards,\nAlex Student");
    expect(f.records.map((r) => r.kind ?? r.direction)).toEqual(["out", "reply"]);
  });

  it("detects a bounce", () => {
    const [f] = analyzeThread(thread("t-tremblay"), opts);
    expect(f.outcome).toBe("bounced");
    expect(f.country).toBe("GB");
    expect(f.records[1].kind).toBe("bounce");
  });

  it("takes the name from the salutation and reads a decline", () => {
    const [f] = analyzeThread(thread("t-lee"), opts);
    expect(f.recipientName).toBe("Sam Lee");
    expect(f.outcome).toBe("declined");
  });

  it("counts follow-ups", () => {
    const [f] = analyzeThread(thread("t-osei"), opts);
    expect(f.sentCount).toBe(2);
    expect(f.outcome).toBe("none");
  });

  it("ignores automatic replies and reads HTML mail", () => {
    const [f] = analyzeThread(thread("t-ivanova"), opts);
    expect(f.outcome).toBe("none");
    expect(f.records[1].kind).toBe("auto_reply");
    expect(f.body).toContain("robotics");
  });

  it("skips mail that is not academic outreach, and mail before the scan date", () => {
    expect(analyzeThread(thread("t-friend"), opts)).toEqual([]);
    expect(analyzeThread(thread("t-doe"), { ...opts, since: new Date("2026-04-01T00:00:00Z") })).toEqual([]);
  });

  it("needs a keyword unless the domain is listed", () => {
    expect(analyzeThread(thread("t-doe"), { ...opts, keywords: ["zebra"] })).toEqual([]);
    expect(analyzeThread(thread("t-doe"), { ...opts, keywords: ["zebra"], domains: ["northfield.edu"] })).toHaveLength(1);
  });
});

describe("statusForOutcome and recommendations", () => {
  it("maps outcomes", () => {
    expect(statusForOutcome("bounced")).toBe("bounced");
    expect(statusForOutcome("none")).toBeNull();
    expect(statusForOutcome("not_opened")).toBeNull();
  });

  const ago = (d: number) => new Date(NOW.getTime() - d * DAY);
  it.each([
    [{ outcome: "positive", sentCount: 1, lastSentAt: ago(30), lastInboundAt: ago(20), fit: null }, "high"],
    [{ outcome: "meeting_offered", sentCount: 1, lastSentAt: ago(10), lastInboundAt: ago(5), fit: null }, "wait"],
    [{ outcome: "none", sentCount: 1, lastSentAt: ago(5), lastInboundAt: null, fit: "A" }, "wait"],
    [{ outcome: "none", sentCount: 1, lastSentAt: ago(16), lastInboundAt: null, fit: "A" }, "maybe"],
    [{ outcome: "none", sentCount: 1, lastSentAt: ago(16), lastInboundAt: null, fit: "C" }, "no"],
    [{ outcome: "none", sentCount: 3, lastSentAt: ago(16), lastInboundAt: null, fit: "A" }, "no"],
    [{ outcome: "none", sentCount: 1, lastSentAt: ago(120), lastInboundAt: null, fit: "A" }, "no"],
    [{ outcome: "declined", sentCount: 1, lastSentAt: ago(16), lastInboundAt: ago(14), fit: "A" }, "no"],
    [{ outcome: "bounced", sentCount: 1, lastSentAt: ago(16), lastInboundAt: ago(16), fit: "A" }, "no"],
  ] as const)("%o → %s", (input, level) => {
    expect(recommendFollowUp(input, NOW).level).toBe(level);
  });
});
