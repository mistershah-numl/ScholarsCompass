import Link from "next/link";
import { ThreadActions } from "@/components/professors/mailbox-thread";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { featureAllowed } from "@/lib/access/features";
import { requireUser } from "@/lib/auth/guards";
import { formatDate } from "@/lib/format";
import { listConnections, listThreads, type ThreadFilters, type ThreadRow } from "@/lib/mailbox";
import { FOLLOW_UP_LEVEL_LABELS, MAIL_OUTCOME_LABELS, type FollowUpLevel } from "@/lib/mailbox/constants";
import { OUTREACH_STATUS_LABELS, type OutreachStatus } from "@/lib/professors/constants";
import { countryName } from "@/lib/profile/reference";

export const metadata = { title: "Mailbox · Professors" };

const VIEWS = [
  ["all", "All"],
  ["pending", "To confirm"],
  ["high", "Follow up: HIGH"],
  ["maybe", "Follow up: Maybe"],
  ["wait", "Wait"],
  ["no", "Don't follow up"],
  ["bounced", "Bounced"],
  ["unmatched", "Not linked"],
] as const;
type View = (typeof VIEWS)[number][0];

const REC_VARIANT: Record<FollowUpLevel, "default" | "secondary" | "outline" | "destructive"> = { high: "default", maybe: "secondary", wait: "outline", no: "outline" };

function filtersFor(view: View, connectionId?: string): ThreadFilters {
  const f: ThreadFilters = { connectionId };
  if (view === "pending") f.pending = true;
  else if (view === "unmatched") f.unmatched = true;
  else if (view === "bounced") f.outcome = "bounced";
  else if (view !== "all") f.recommendation = view;
  return f;
}

export default async function MailboxPage({ searchParams }: PageProps<"/dashboard/professors/mailbox">) {
  const ctx = await requireUser({ next: "/dashboard/professors/mailbox" });
  const sp = await searchParams;
  const connections = await listConnections(ctx.user.id);
  const connectionId = typeof sp.connection === "string" && connections.some((c) => c.id === sp.connection) ? sp.connection : undefined;
  const view = (VIEWS.find(([v]) => v === sp.view)?.[0] ?? "all") as View;
  const [all, rows] = await Promise.all([listThreads(ctx.user.id, { connectionId }), listThreads(ctx.user.id, filtersFor(view, connectionId))]);
  const count = (v: View) => {
    const f = filtersFor(v);
    return all.filter((r) => (f.pending ? r.thread.suggestion === "pending" : f.unmatched ? !r.thread.professorId : f.outcome ? r.thread.outcome === f.outcome : f.recommendation ? r.thread.recommendation === f.recommendation : true)).length;
  };
  const href = (o: { view?: View; connection?: string | null }) => {
    const p = new URLSearchParams();
    const c = o.connection === undefined ? connectionId : o.connection;
    if (c) p.set("connection", c);
    const v = o.view ?? view;
    if (v !== "all") p.set("view", v);
    const s = p.toString();
    return `/dashboard/professors/mailbox${s ? `?${s}` : ""}`;
  };
  const exportQs = connectionId ? `&connection=${connectionId}` : "";
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/dashboard/professors?tab=contacted" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
            ← Professors
          </Link>
          <h1 className="mt-1 font-heading text-2xl font-semibold tracking-tight">Mailbox</h1>
          <p className="text-sm text-muted-foreground">Outreach found in your connected mailboxes. Statuses change only when you confirm them.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/dashboard/settings/mailboxes" className={buttonVariants({ variant: "outline" })}>
            Mailbox settings
          </Link>
          {all.length ? (
            <>
              <a href={`/dashboard/professors/mailbox/export?format=xlsx${exportQs}`} className={buttonVariants({ variant: "outline" })} download>
                Export .xlsx
              </a>
              <a href={`/dashboard/professors/mailbox/export?format=csv${exportQs}`} className={buttonVariants({ variant: "outline" })} download>
                Export .csv
              </a>
            </>
          ) : null}
        </div>
      </div>

      {connections.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {featureAllowed(ctx.settings.featureFlags, "mailbox_import", ctx.isAdmin) ? (
            <>
              No mailbox is connected, so there is nothing to show.{" "}
              <Link href="/dashboard/settings/mailboxes" className="underline underline-offset-4">
                Connect Gmail or Outlook
              </Link>{" "}
              to import the outreach you already sent.
            </>
          ) : (
            "Mailbox import is turned off on this site."
          )}
        </p>
      ) : (
        <>
          {connections.length > 1 ? (
            <nav aria-label="Mailboxes" className="flex flex-wrap gap-1">
              <Link href={href({ connection: null })} aria-current={!connectionId ? "page" : undefined} className={buttonVariants({ size: "sm", variant: !connectionId ? "secondary" : "ghost" })}>
                All mailboxes
              </Link>
              {connections.map((c) => (
                <Link key={c.id} href={href({ connection: c.id })} aria-current={connectionId === c.id ? "page" : undefined} className={buttonVariants({ size: "sm", variant: connectionId === c.id ? "secondary" : "ghost" })}>
                  {c.label}
                </Link>
              ))}
            </nav>
          ) : null}
          <nav aria-label="Filter" className="-mx-1 flex gap-1 overflow-x-auto border-b px-1">
            {VIEWS.map(([v, label]) => (
              <Link
                key={v}
                href={href({ view: v })}
                aria-current={view === v ? "page" : undefined}
                className="-mb-px shrink-0 border-b-2 border-transparent px-3 py-2 text-sm whitespace-nowrap text-muted-foreground hover:text-foreground aria-[current=page]:border-primary aria-[current=page]:font-medium aria-[current=page]:text-foreground"
              >
                {label} <span className="text-xs">({count(v)})</span>
              </Link>
            ))}
          </nav>
          {rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {all.length === 0
                ? connections.some((c) => c.syncStatus !== "idle")
                  ? "The first sync is still running. Check back in a few minutes."
                  : connections.some((c) => c.lastSyncedAt)
                    ? "No outreach emails matched your scan settings. Try more keywords or an earlier date in Mailbox settings."
                    : "Nothing imported yet. Start a sync in Mailbox settings."
                : "Nothing in this view."}
            </p>
          ) : (
            <ul className="grid gap-3">
              {rows.map((r) => (
                <ThreadCard key={r.thread.id} row={r} showLabel={!connectionId && connections.length > 1} />
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

function ThreadCard({ row, showLabel }: { row: ThreadRow; showLabel: boolean }) {
  const t = row.thread;
  const name = row.professorName ?? t.recipientName ?? t.recipientEmail;
  const university = row.professorUniversity ?? t.university;
  const followUps = Math.max(0, t.sentCount - 1);
  return (
    <li className="grid gap-3 rounded-xl border p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="grid gap-0.5">
          <p className="font-medium">
            {name}
            {university ? <span className="font-normal text-muted-foreground"> · {university}</span> : null}
            {t.country ? <span className="font-normal text-muted-foreground"> · {countryName(t.country)}</span> : null}
          </p>
          <p className="text-sm text-muted-foreground">
            {t.recipientEmail}
            {showLabel ? ` · ${row.label}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant={t.outcome === "bounced" || t.outcome === "declined" ? "destructive" : t.outcome === "none" ? "outline" : "secondary"}>{MAIL_OUTCOME_LABELS[t.outcome]}</Badge>
          <Badge variant={REC_VARIANT[t.recommendation]} title={t.recommendationReason}>
            Follow up: {FOLLOW_UP_LEVEL_LABELS[t.recommendation]}
          </Badge>
          {row.outreachStatus ? <Badge variant="outline">Status: {OUTREACH_STATUS_LABELS[row.outreachStatus as OutreachStatus]}</Badge> : null}
        </div>
      </div>
      <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
        <dt className="text-muted-foreground">Subject</dt>
        <dd>{t.subject || "(no subject)"}</dd>
        <dt className="text-muted-foreground">Sent</dt>
        <dd>
          {formatDate(t.firstSentAt)}
          {followUps ? `, ${followUps} follow-up${followUps === 1 ? "" : "s"} (last ${formatDate(t.lastSentAt)})` : ""}
        </dd>
        {t.lastInboundAt ? (
          <>
            <dt className="text-muted-foreground">Last response</dt>
            <dd>
              {formatDate(t.lastInboundAt)}
              {t.outcomeQuote ? <q className="ml-1 text-muted-foreground italic">{t.outcomeQuote}</q> : null}
              {t.outcomeSource === "ai" ? <span className="ml-1 text-xs text-muted-foreground">(read by AI)</span> : null}
            </dd>
          </>
        ) : null}
        <dt className="text-muted-foreground">Next</dt>
        <dd>{t.recommendationReason}</dd>
        {t.correctedEmail ? (
          <>
            <dt className="text-muted-foreground">Current address</dt>
            <dd>
              {t.correctedEmail.email}{" "}
              <a href={t.correctedEmail.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
                source
              </a>
            </dd>
          </>
        ) : null}
      </dl>
      <details className="text-sm">
        <summary className="cursor-pointer text-muted-foreground">Show emails ({t.messages.length})</summary>
        <ol className="mt-2 grid gap-3">
          {t.messages.map((m) => (
            <li key={m.id} className="grid gap-1 rounded-md bg-muted/40 p-3">
              <p className="text-xs text-muted-foreground">
                {m.direction === "out" ? "You wrote" : m.kind === "bounce" ? "Bounce" : m.kind === "auto_reply" ? "Automatic reply" : m.kind === "not_opened" ? "Read receipt" : "Reply"} ·{" "}
                {formatDate(m.at)}
              </p>
              <p className="whitespace-pre-wrap">{m.body.slice(0, 4000)}</p>
            </li>
          ))}
        </ol>
      </details>
      <ThreadActions
        threadId={t.id}
        recipient={t.recipientName ?? t.recipientEmail}
        suggestion={t.suggestion === "pending" && t.suggestedStatus ? { status: t.suggestedStatus as OutreachStatus } : null}
        linked={t.professorId ? { professorId: t.professorId, name: row.professorName ?? name } : null}
        canFindAddress={t.outcome === "bounced" && Boolean(t.professorId)}
      />
    </li>
  );
}
