import type { MailRecord } from "@/lib/db/schema/mailbox";
import type { OutreachStatus, PriorityGrade } from "@/lib/professors/constants";
import type { FollowUpLevel, MailOutcome } from "./constants";
import {
  cleanName,
  countryFromDomain,
  domainOf,
  flatten,
  isAcademicDomain,
  keywordHit,
  lowerEmail,
  salutationName,
  sameOrganisation,
  sentenceAt,
  stripQuoted,
  stripSignature,
  type Address,
  type MailMessage,
} from "./parse";

/**
 * Reading outreach threads (BP §6A.3). Rules are deterministic and quote the
 * sentence they matched, so every detected outcome can be shown with its
 * evidence; an optional AI pass can refine human replies, but only with a quote
 * that is literally in the reply.
 */

export type ReplyOutcome = Extract<MailOutcome, "replied" | "meeting_offered" | "positive" | "on_hold" | "declined">;
export type Classified = { outcome: ReplyOutcome; quote: string };
export type ClassifyFn = (reply: string) => Promise<Classified | null>;

const DAY = 24 * 60 * 60 * 1000;

const DECLINED =
  /\b(no (open|available|vacant|funded) (positions?|spots?|openings?|places?|slots?)|no openings|(am|are|is) not (currently )?(taking|accepting|recruiting|looking for|admitting)|(not|no longer) (taking|accepting|recruiting) (any )?(new )?(students|graduate students|applicants)|(do not|don't|cannot|can't|won't) (take|accept|supervise|admit) (any )?(new )?(students|more)|no funding|lack of funding|unable to (take|accept|supervise|offer|admit)|not (in a position|able) to (take|accept|supervise|offer)|(my|our) (group|lab) is (currently )?full|regret to (inform|say)|i am retired|i have retired|will not be (taking|accepting))\b/i;
const MEETING =
  /\b(interview|schedule (a|an) (call|meeting|zoom|chat|time)|set up (a|an) (call|meeting|zoom|chat|time)|(happy|glad|delighted|pleased) to (meet|talk|chat|have a (call|chat))|let'?s (meet|talk|have a (call|chat))|available (for|to) (a )?(call|meeting|chat|talk)|(zoom|teams|skype|google meet) (call|meeting|link)|book a (time|slot)|calendly)\b/i;
const POSITIVE =
  /\b(send (me )?your (cv|resume|transcripts?|grades)|please (formally )?apply|encourage you to apply|(i am|i'm) (interested|happy to consider|open to)|sounds (great|interesting|like a good fit)|good fit|would be (happy|glad) to (support|supervise|consider)|i (do )?have (a )?(funded )?(position|opening|spot)s?)\b/i;
const ON_HOLD =
  /\b(get back to you|will (let you know|be in touch|reply|respond) (later|soon|after)|(after|once) (the|my) (deadline|travel|conference|semester|grant|funding decision)|keep (you|your (application|profile|cv)) in mind|on hold|funding (is )?(still )?(pending|not (yet )?confirmed|uncertain)|(not|don't) (yet )?know (yet )?(whether|if) (i|we) (will )?have funding|too early to (say|tell)|(currently|i am) (travel+ing|away|on leave|on sabbatical))\b/i;

/** Rules for a human reply. The quote is the sentence that matched, or the first sentence. */
export function classifyReplyRules(reply: string): Classified {
  const flat = flatten(stripQuoted(reply));
  for (const [re, outcome] of [
    [DECLINED, "declined"],
    [MEETING, "meeting_offered"],
    [POSITIVE, "positive"],
    [ON_HOLD, "on_hold"],
  ] as const) {
    const m = re.exec(flat);
    if (m) return { outcome, quote: sentenceAt(flat, m.index) };
  }
  return { outcome: "replied", quote: sentenceAt(flat, 0) };
}

const BOUNCE_FROM = /^(mailer-daemon|postmaster|mail-daemon|mailerdaemon|bounce[s]?|no-?reply-?bounce)@/i;
const BOUNCE_SUBJECT =
  /(undeliverable|undelivered mail|delivery status notification \(failure\)|delivery has failed|mail delivery failed|returned mail|failure notice|delivery failure|address not found|message not delivered|non remis|unzustellbar)/i;

export function isBounce(m: MailMessage): boolean {
  return BOUNCE_FROM.test(m.from.email) || BOUNCE_SUBJECT.test(m.subject) || /mail delivery (subsystem|system)/i.test(m.from.name ?? "");
}

export function isAutoReply(m: MailMessage): boolean {
  const auto = m.headers["auto-submitted"];
  if (auto && auto.toLowerCase() !== "no") return true;
  if (m.headers["x-autoreply"] || m.headers["x-autorespond"] || /auto[_-]?reply/i.test(m.headers["precedence"] ?? "")) return true;
  return /^\s*(automatic reply|auto(matic)?[- ]?reply|autoreply|out of (the )?office|réponse automatique|abwesenheitsnotiz|respuesta automática)\b/i.test(m.subject);
}

export function isNotOpened(m: MailMessage): boolean {
  return /^\s*not read:|\(not read\)|deleted without being read|supprimé sans avoir été lu/i.test(`${m.subject} ${m.text.slice(0, 300)}`);
}

export type ThreadFinding = {
  recipient: Address;
  recipientName: string | null;
  domain: string;
  country: string | null;
  field: string | null;
  subject: string;
  body: string;
  firstSentAt: Date;
  lastSentAt: Date;
  sentCount: number;
  lastInboundAt: Date | null;
  records: MailRecord[];
  outcome: MailOutcome;
  outcomeQuote: string | null;
  /** Human replies, newest last, for an optional AI pass. */
  replies: { at: Date; text: string; rules: Classified }[];
};

export type ScanOptions = { keywords: string[]; domains: string[]; since: Date };

const MAX_RECIPIENTS = 5;

const cleanBody = (text: string) => stripSignature(stripQuoted(text)).slice(0, 20_000);

/**
 * Outreach in one thread: academic recipients of the owner's sent mail that match a
 * keyword (or a domain the user listed), with replies, bounces and follow-ups.
 */
export function analyzeThread(messages: MailMessage[], opts: ScanOptions): ThreadFinding[] {
  const msgs = [...messages].sort((a, b) => a.date.getTime() - b.date.getTime());
  const sent = msgs.filter((m) => m.sent && m.date.getTime() >= opts.since.getTime());
  if (!sent.length) return [];
  const recipients = new Map<string, Address>();
  for (const m of sent) {
    if (m.to.length > MAX_RECIPIENTS) continue;
    for (const a of m.to) {
      const key = lowerEmail(a.email);
      if (!recipients.has(key) && isAcademicDomain(domainOf(a.email), opts.domains)) recipients.set(key, a);
    }
  }
  const out: ThreadFinding[] = [];
  for (const [key, addr] of recipients) {
    const mine = sent.filter((m) => m.to.some((a) => lowerEmail(a.email) === key));
    const domain = domainOf(addr.email);
    const listed = opts.domains.some((d) => domain === d.toLowerCase() || domain.endsWith(`.${d.toLowerCase()}`));
    const field = mine.map((m) => keywordHit(`${m.subject}\n${m.text}`, opts.keywords)).find(Boolean) ?? null;
    if (!field && !listed) continue;
    const first = mine[0];
    const records: MailRecord[] = mine.map((m) => ({
      id: m.id,
      direction: "out",
      at: m.date.toISOString(),
      from: m.from.email,
      to: m.to.map((a) => a.email),
      subject: m.subject,
      body: cleanBody(m.text),
    }));
    const replies: ThreadFinding["replies"] = [];
    let lastBounce: Date | null = null;
    let notOpened = false;
    for (const m of msgs) {
      if (m.sent || m.date.getTime() < first.date.getTime()) continue;
      let kind: MailRecord["kind"] | null = null;
      if (isBounce(m)) {
        const mentions = m.text.toLowerCase().includes(key);
        if (mentions || recipients.size === 1) {
          kind = "bounce";
          lastBounce = m.date;
        }
      } else if (lowerEmail(m.from.email) === key || sameOrganisation(domainOf(m.from.email), domain)) {
        if (isAutoReply(m)) kind = "auto_reply";
        else if (isNotOpened(m)) {
          kind = "not_opened";
          notOpened = true;
        } else {
          kind = "reply";
          replies.push({ at: m.date, text: m.text, rules: classifyReplyRules(m.text) });
        }
      }
      if (!kind) continue;
      records.push({ id: m.id, direction: "in", at: m.date.toISOString(), from: m.from.email, to: m.to.map((a) => a.email), subject: m.subject, body: cleanBody(m.text), kind });
    }
    records.sort((a, b) => a.at.localeCompare(b.at));
    const lastReply = replies[replies.length - 1] ?? null;
    let outcome: MailOutcome = "none";
    let quote: string | null = null;
    if (lastBounce && (!lastReply || lastBounce.getTime() > lastReply.at.getTime())) outcome = "bounced";
    else if (lastReply) {
      outcome = lastReply.rules.outcome;
      quote = lastReply.rules.quote;
    } else if (notOpened) outcome = "not_opened";
    const inbound = records.filter((r) => r.direction === "in");
    out.push({
      recipient: addr,
      recipientName: cleanName(addr.name, addr.email) ?? salutationName(first.text),
      domain,
      country: countryFromDomain(domain),
      field,
      subject: first.subject,
      body: cleanBody(first.text),
      firstSentAt: first.date,
      lastSentAt: mine[mine.length - 1].date,
      sentCount: mine.length,
      lastInboundAt: inbound.length ? new Date(inbound[inbound.length - 1].at) : null,
      records,
      outcome,
      outcomeQuote: quote,
      replies,
    });
  }
  return out;
}

/** The outreach status an outcome suggests; null when it suggests nothing. */
export function statusForOutcome(outcome: MailOutcome): OutreachStatus | null {
  return outcome === "none" || outcome === "not_opened" ? null : outcome;
}

/**
 * Follow-up recommendation (BP §6A.3): HIGH (positive or meeting, no news for 2+ weeks),
 * Maybe (strong fit, one email, 2+ weeks old), Wait (sent under 10 days ago),
 * No (declined, bounced, 3+ unanswered, or gone silent).
 */
export function recommendFollowUp(
  t: { outcome: MailOutcome; sentCount: number; lastSentAt: Date; lastInboundAt: Date | null; fit: PriorityGrade | null },
  now: Date,
): { level: FollowUpLevel; reason: string } {
  const days = (d: Date) => Math.floor((now.getTime() - d.getTime()) / DAY);
  const last = t.lastInboundAt && t.lastInboundAt > t.lastSentAt ? t.lastInboundAt : t.lastSentAt;
  const since = days(last);
  switch (t.outcome) {
    case "declined":
      return { level: "no", reason: "They declined." };
    case "bounced":
      return { level: "no", reason: "The email bounced. Find their current address before writing again." };
    case "meeting_offered":
    case "positive":
      return since >= 14
        ? { level: "high", reason: `Positive reply, and no news for ${since} days.` }
        : { level: "wait", reason: `Positive reply ${since} day${since === 1 ? "" : "s"} ago. Give it two weeks.` };
    case "replied":
    case "on_hold":
      if (since >= 60) return { level: "no", reason: `They replied, then went silent for ${since} days.` };
      return since >= 14 ? { level: "maybe", reason: `They replied ${since} days ago; a short follow-up is reasonable.` } : { level: "wait", reason: `They replied ${since} day${since === 1 ? "" : "s"} ago.` };
    default: {
      const sentDays = days(t.lastSentAt);
      if (t.sentCount >= 3) return { level: "no", reason: `${t.sentCount} emails without a reply.` };
      if (sentDays < 10) return { level: "wait", reason: `Sent ${sentDays} day${sentDays === 1 ? "" : "s"} ago.` };
      if (sentDays > 90) return { level: "no", reason: `No reply in ${sentDays} days; they have gone silent.` };
      if (sentDays < 14) return { level: "wait", reason: `Sent ${sentDays} days ago. Wait two weeks before following up.` };
      const strong = t.fit === null || t.fit === "A" || t.fit === "B";
      if (t.sentCount === 1) return strong ? { level: "maybe", reason: `${t.fit ? `Fit ${t.fit}, o` : "O"}ne email only, sent ${sentDays} days ago.` } : { level: "no", reason: "Weak fit, and one email is enough." };
      return strong && sentDays >= 21 ? { level: "maybe", reason: `Two emails without a reply; the last ${sentDays} days ago. One more at most.` } : { level: "wait", reason: "Two emails without a reply. Wait before a last one." };
    }
  }
}
