/**
 * Phase 6 exit checks: credits decrement only for platform-key calls; concurrent
 * spends can't overdraw; a failed action refunds; chat tools only propose changes,
 * re-check ownership on Apply, and never touch other users' data.
 */
import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createKey } from "@/lib/ai/keys";
import { setModelFactoryForTests } from "@/lib/ai/providers";
import { parseAiSettings } from "@/lib/ai/settings";
import { registerUser } from "@/lib/auth/service";
import { createThread, decideProposal, listMessages, runTurn, type TurnEvent } from "@/lib/chat";
import { adjustCredits, balanceMismatches, CreditError, getBalances, refund, refundByRef, reserve } from "@/lib/credits";
import { db } from "@/lib/db";
import { outreach, professors, savedOpportunities } from "@/lib/db/schema";
import { createPrivateOpportunity } from "@/lib/opportunities";
import { opportunityFormDefaults } from "@/lib/opportunities/form-defaults";
import { opportunityFormSchema } from "@/lib/opportunities/schemas";
import { saveProfessor, upsertCatalogProfessor } from "@/lib/professors";
import { readSettingsFresh, updateSettings } from "@/lib/settings";
import { createOwner } from "@/lib/setup";
import { hasTestDb, resetDatabase } from "@/tests/helpers/db";

const PASSWORD = "correct horse battery staple";
const usage = {
  inputTokens: { total: 100, noCache: 100, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 20, text: 20, reasoning: undefined },
};

/** Each call streams the next script: text, or a tool call followed (next step) by text. */
let scripts: ({ text: string } | { tool: string; input: unknown })[] = [];
function useStreamingModel() {
  setModelFactoryForTests({
    language: () =>
      new MockLanguageModelV4({
        doStream: async () => {
          const s = scripts.shift() ?? { text: "Done." };
          const chunks: unknown[] =
            "text" in s
              ? [
                  { type: "text-start" as const, id: "t" },
                  { type: "text-delta" as const, id: "t", delta: s.text },
                  { type: "text-end" as const, id: "t" },
                  { type: "finish" as const, finishReason: { unified: "stop" as const, raw: undefined }, usage },
                ]
              : [
                  { type: "tool-call" as const, toolCallId: "c1", toolName: s.tool, input: JSON.stringify(s.input) },
                  { type: "finish" as const, finishReason: { unified: "tool-calls" as const, raw: undefined }, usage },
                ];
          return { stream: simulateReadableStream({ chunks }) } as never;
        },
      }),
    embedding: () => {
      throw new Error("not used");
    },
  });
}

async function setCredits(costs: Record<string, number>) {
  await updateSettings({ credits: { costs } }, null);
}
async function setAi(patch: Record<string, unknown>) {
  const current = parseAiSettings((await readSettingsFresh()).ai);
  await updateSettings({ ai: { ...current, ...patch } }, null);
}
async function turn(userId: string, threadId: string, text: string) {
  const events: TurnEvent[] = [];
  await runTurn(userId, threadId, { text }, new AbortController().signal, (e) => void events.push(e));
  return events;
}

describe.skipIf(!hasTestDb)("phase 6: chat, tools and credits", () => {
  let ownerId: string;
  let userId: string;
  let otherId: string;

  beforeEach(async () => {
    await resetDatabase();
    scripts = [];
    useStreamingModel();
    ownerId = await createOwner({ email: "owner@example.com", name: "Owner", password: PASSWORD });
    userId = (await registerUser({ email: "u@example.com", name: "User", password: PASSWORD, consumeInvite: false })).id;
    otherId = (await registerUser({ email: "o@example.com", name: "Other", password: PASSWORD, consumeInvite: false })).id;
    await createKey({ owner: { type: "platform" }, provider: "anthropic", label: "Platform", secret: "sk-ant-platform-0000000000000000PLAT", createdBy: ownerId });
  });
  afterEach(() => setModelFactoryForTests(undefined));

  it("charges only platform-key calls, refuses at zero, and never overdraws under concurrency", async () => {
    await setCredits({ coach_message: 1 });
    const thread = await createThread(userId, "coach", null, "general");

    // No credits: an honest message, nothing stored as an answer.
    const refused = await turn(userId, thread.id, "Hi");
    expect(refused.find((e) => e.type === "error")).toMatchObject({ code: "credits" });

    await adjustCredits({ userId, pool: "coach", delta: 2, reason: "admin_adjustment", note: "test", createdBy: ownerId });
    scripts.push({ text: "Hello there." });
    const ok = await turn(userId, thread.id, "Hi again");
    expect(ok.find((e) => e.type === "done")).toBeTruthy();
    expect((await getBalances(userId)).coach).toBe(1);
    // The general pool is untouched.
    expect((await getBalances(userId)).general).toBe(0);

    // With the user's own key (exemption on), nothing is spent.
    await createKey({ owner: { type: "user", userId }, provider: "anthropic", label: "Mine", secret: "sk-ant-user-1111111111111111111USER", createdBy: userId });
    scripts.push({ text: "Own key answer." });
    await turn(userId, thread.id, "One more");
    expect((await getBalances(userId)).coach).toBe(1);

    // Exemption off: the user's key spends credits too.
    await setAi({ byokExemptFromCredits: false });
    scripts.push({ text: "Charged." });
    await turn(userId, thread.id, "And again");
    expect((await getBalances(userId)).coach).toBe(0);

    // Two concurrent reservations against a balance for one: exactly one succeeds.
    await adjustCredits({ userId, pool: "general", delta: 1, reason: "admin_adjustment", createdBy: ownerId });
    await setCredits({ coach_message: 1, opportunity_chat: 1 });
    const results = await Promise.allSettled([reserve(userId, "opportunity_chat", "platform"), reserve(userId, "opportunity_chat", "platform")]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason).toBeInstanceOf(CreditError);
    expect((await getBalances(userId)).general).toBe(0);

    // A failed action refunds everything; refundByRef is idempotent.
    await adjustCredits({ userId, pool: "general", delta: 3, reason: "admin_adjustment", createdBy: ownerId });
    const r = await reserve(userId, "opportunity_chat", "platform", { ref: "run:x" });
    await refund(r);
    await refundByRef(userId, "run:x");
    expect((await getBalances(userId)).general).toBe(3);
    expect(await balanceMismatches()).toEqual([]);
  });

  it("tools propose; Apply re-checks ownership; other users' items are out of reach", async () => {
    const form = (title: string, url: string) => opportunityFormSchema.parse({ ...opportunityFormDefaults(null), title, type: "program", officialUrl: url, institution: "Example University", country: "CA" });
    const opp = await createPrivateOpportunity(userId, form("MSc in Security", "https://example.edu/msc"));
    const thread = await createThread(userId, "opportunity", opp.id);
    scripts.push({ tool: "update_tracking", input: { status: "preparing", priority: "high", appendNote: "Ask for a fee waiver." } }, { text: "I suggested changes; click Apply." });
    await turn(userId, thread.id, "Mark this as preparing, high priority.");
    // Nothing changed yet.
    const before = await db.select().from(savedOpportunities).where(eq(savedOpportunities.userId, userId));
    expect(before).toHaveLength(0);
    const msgs = await listMessages(userId, thread.id);
    const answer = msgs[msgs.length - 1];
    const proposal = answer.parts.proposals![0];
    expect(proposal.status).toBe("pending");

    // Another user can't apply it.
    await expect(decideProposal(otherId, answer.id, proposal.id, true)).rejects.toThrow();
    await decideProposal(userId, answer.id, proposal.id, true);
    const [saved] = await db.select().from(savedOpportunities).where(eq(savedOpportunities.userId, userId));
    expect(saved).toMatchObject({ status: "preparing", priority: "high" });
    expect(saved.notes).toContain("fee waiver");
    await expect(decideProposal(userId, answer.id, proposal.id, true)).rejects.toThrow(/Already applied/);

    // A tool aimed at someone else's private item is refused, and nothing is proposed.
    const theirs = await createPrivateOpportunity(otherId, form("Other program", "https://example.edu/other"));
    scripts.push({ tool: "update_tracking", input: { target: { kind: "opportunity", id: theirs.id }, status: "applied" } }, { text: "Could not." });
    await turn(userId, thread.id, "Change their item");
    const after = await listMessages(userId, thread.id);
    expect(after[after.length - 1].parts.proposals ?? []).toHaveLength(0);
    expect(after[after.length - 1].parts.tools?.[0]).toMatchObject({ name: "update_tracking", ok: false });

    // Threads of other users are not readable.
    await expect(listMessages(otherId, thread.id)).rejects.toThrow();

    // Professor chat: a status proposal applies to the user's own outreach only.
    const prof = await upsertCatalogProfessor({ fullName: "Ada Byron", university: "Example University", profileUrl: "https://cs.example.edu/ada", sources: [], verificationStatus: "verified" }, [], [], { via: "admin", actorId: null });
    await saveProfessor(otherId, prof.id);
    const pt = await createThread(userId, "professor", prof.id);
    scripts.push({ tool: "update_tracking", input: { status: "contacted" } }, { text: "Proposed." });
    await turn(userId, pt.id, "I emailed her");
    const pm = (await listMessages(userId, pt.id)).at(-1)!;
    await decideProposal(userId, pm.id, pm.parts.proposals![0].id, true);
    const rows = await db.select({ userId: outreach.userId, status: outreach.status }).from(outreach).where(eq(outreach.professorId, prof.id));
    expect(rows.find((r) => r.userId === userId)?.status).toBe("contacted");
    expect(rows.find((r) => r.userId === otherId)?.status).toBe("to_contact");
    expect(await db.select().from(professors).where(and(eq(professors.id, prof.id)))).toHaveLength(1);
  });
});
