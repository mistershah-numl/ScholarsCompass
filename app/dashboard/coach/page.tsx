import Link from "next/link";
import { ChatPanel } from "@/components/chat/chat-panel";
import { CoachThreads } from "@/components/chat/coach-threads";
import { featureAllowed, featureOffMessage } from "@/lib/access/features";
import { requireUser } from "@/lib/auth/guards";
import { getThread, listChatThreads, listMessages } from "@/lib/chat";
import { COACH_MODE_LABELS, COACH_SUGGESTIONS, type CoachMode } from "@/lib/chat/constants";
import { getBalances } from "@/lib/credits";
import { formatCredits } from "@/lib/credits/constants";

export const metadata = { title: "Coach" };

export default async function CoachPage({ searchParams }: PageProps<"/dashboard/coach">) {
  const ctx = await requireUser({ next: "/dashboard/coach" });
  if (!featureAllowed(ctx.settings.featureFlags, "coach", ctx.isAdmin)) {
    return (
      <div className="grid gap-2">
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Coach</h1>
        <p className="text-sm text-muted-foreground">{featureOffMessage(ctx.settings.featureFlags, "coach")}</p>
      </div>
    );
  }
  const sp = await searchParams;
  const threads = await listChatThreads(ctx.user.id, "coach", null);
  const wanted = typeof sp.thread === "string" && /^[0-9a-f-]{36}$/i.test(sp.thread) ? await getThread(ctx.user.id, sp.thread) : null;
  const active = wanted && wanted.scope === "coach" ? wanted : (threads[0] ?? null);
  const [messages, balances] = await Promise.all([active ? listMessages(ctx.user.id, active.id) : Promise.resolve([]), getBalances(ctx.user.id)]);
  const mode = (active?.mode as CoachMode | null) ?? "general";
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-semibold tracking-tight">Coach</h1>
          <p className="text-sm text-muted-foreground">
            A mentor for the whole journey. It reads your profile, saved items, outreach and deadlines. It gives no visa or legal rulings and never predicts admission
            outcomes.
          </p>
        </div>
        <p className="text-sm text-muted-foreground">
          Coach credits: <span className="font-medium text-foreground">{formatCredits(balances.coach)}</span>{" "}
          <Link href="/dashboard/plans" className="underline underline-offset-4">
            Plans
          </Link>
        </p>
      </div>
      <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
        <CoachThreads threads={threads} activeId={active?.id ?? null} />
        {active ? (
          <div className="grid content-start gap-2">
            <h2 className="font-medium">
              {active.title} <span className="text-sm font-normal text-muted-foreground">· {COACH_MODE_LABELS[mode]}</span>
            </h2>
            <ChatPanel
              key={active.id}
              scope="coach"
              entityId={null}
              threads={[active]}
              initialThreadId={active.id}
              initialMessages={messages}
              suggestions={COACH_SUGGESTIONS[mode]}
              allowNotes={false}
              showThreadPicker={false}
            />
          </div>
        ) : (
          <p className="rounded-xl border p-6 text-sm text-muted-foreground">Start a chat on the left. Each mode sets how the Coach helps you.</p>
        )}
      </div>
    </div>
  );
}
