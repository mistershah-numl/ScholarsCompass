import Link from "next/link";
import { AddDeadlineForm, CalendarFeedCard, DeadlineRowActions } from "@/components/deadlines/deadline-controls";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/guards";
import { groupOf, hasCalendarFeed, listDeadlines, type DeadlineGroup, type DeadlineItem } from "@/lib/deadlines";
import { countdownLabel } from "@/lib/opportunities/dates";
import { getProfile } from "@/lib/profile";
import { cn } from "@/lib/utils";

export const metadata = { title: "Deadlines" };

const GROUP_LABELS: Record<DeadlineGroup, string> = { overdue: "Overdue", week: "This week", month: "This month", later: "Later" };
const KIND_LABELS = { opportunity: "Application", personal: "Personal", interview: "Interview", follow_up: "Follow-up", plan: "Plan" } as const;

export default async function DeadlinesPage({ searchParams }: PageProps<"/dashboard/deadlines">) {
  const ctx = await requireUser({ next: "/dashboard/deadlines" });
  const sp = await searchParams;
  const view = sp.view === "month" ? "month" : "list";
  const kind = typeof sp.kind === "string" && ["opportunity", "personal", "interview", "follow_up", "plan"].includes(sp.kind) ? sp.kind : "";
  const showDone = sp.done === "1";
  const [items, feed, profile] = await Promise.all([listDeadlines(ctx.user.id, { includeDone: showDone }), hasCalendarFeed(ctx.user.id), getProfile(ctx.user.id)]);
  const tz = profile.timezone ?? "UTC";
  const now = new Date();
  const filtered = items.filter((i) => (!kind || i.kind === kind) && (showDone || !i.snoozedUntil || i.snoozedUntil <= now || i.dueAt.getTime() - now.getTime() > 7 * 864e5));
  const snoozed = items.filter((i) => !i.doneAt && i.snoozedUntil && i.snoozedUntil > now && i.dueAt.getTime() - now.getTime() <= 7 * 864e5).length;
  const fmt = (d: Date) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: tz }).format(d);
  const link = (extra: Record<string, string>) => {
    const p = new URLSearchParams({ ...(view === "month" ? { view } : {}), ...(kind ? { kind } : {}), ...(showDone ? { done: "1" } : {}), ...extra });
    for (const [k, v] of [...p.entries()]) if (!v) p.delete(k);
    return `/dashboard/deadlines?${p}`;
  };

  return (
    <div className="grid gap-6">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Deadlines</h1>
        <p className="text-sm text-muted-foreground">
          Deadlines of the opportunities you saved, your own deadlines, interviews and professor follow-ups. Times are shown in {tz.replace(/_/g, " ")}.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <nav aria-label="Deadline views" className="flex gap-1">
          <Link href={link({ view: "" })} aria-current={view === "list" ? "page" : undefined} className={cn("rounded-md px-3 py-1.5", view === "list" ? "bg-muted font-medium" : "text-muted-foreground")}>
            List
          </Link>
          <Link href={link({ view: "month" })} aria-current={view === "month" ? "page" : undefined} className={cn("rounded-md px-3 py-1.5", view === "month" ? "bg-muted font-medium" : "text-muted-foreground")}>
            Month
          </Link>
        </nav>
        <span className="mx-2 h-5 w-px bg-border" aria-hidden="true" />
        {(["", "opportunity", "personal", "interview", "follow_up", "plan"] as const).map((k) => (
          <Link key={k || "all"} href={link({ kind: k })} aria-current={kind === k ? "true" : undefined} className={cn("rounded-full border px-3 py-1", kind === k ? "border-primary bg-primary/5" : "text-muted-foreground")}>
            {k ? KIND_LABELS[k] : "All"}
          </Link>
        ))}
        <Link href={link({ done: showDone ? "" : "1" })} className="ml-auto text-muted-foreground underline underline-offset-4">
          {showDone ? "Hide done" : "Show done"}
        </Link>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="grid content-start gap-6">
          {filtered.length === 0 ? (
            <p className="rounded-lg border p-6 text-center text-sm text-muted-foreground">
              No deadlines{kind ? " of this type" : ""}. Save opportunities with dates, or add your own deadline.
            </p>
          ) : view === "month" ? (
            <MonthView items={filtered} tz={tz} now={now} month={typeof sp.month === "string" ? sp.month : ""} link={link} />
          ) : (
            (["overdue", "week", "month", "later"] as const).map((g) => {
              const list = filtered.filter((i) => groupOf(i, now) === g);
              if (!list.length) return null;
              return (
                <section key={g} aria-labelledby={`g-${g}`} className="grid gap-2">
                  <h2 id={`g-${g}`} className={cn("text-sm font-medium", g === "overdue" && "text-destructive")}>
                    {GROUP_LABELS[g]} <span className="text-muted-foreground">({list.length})</span>
                  </h2>
                  <ul className="grid gap-2">
                    {list.map((i) => (
                      <Row key={i.key} item={i} when={fmt(i.dueAt)} countdown={countdownLabel(i.dueAt, now)} />
                    ))}
                  </ul>
                </section>
              );
            })
          )}
          {snoozed ? <p className="text-xs text-muted-foreground">{snoozed} snoozed deadline(s) hidden for now.</p> : null}
        </div>
        <div className="grid content-start gap-6">
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Add a deadline</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <AddDeadlineForm />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Calendar feed</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <CalendarFeedCard enabled={feed} />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Row({ item, when, countdown }: { item: DeadlineItem; when: string; countdown: string }) {
  return (
    <li className={cn("flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3", item.doneAt && "opacity-60")}>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">{KIND_LABELS[item.kind]}</Badge>
          {item.href ? (
            <Link href={item.href} className={cn("font-medium underline-offset-4 hover:underline", item.doneAt && "line-through")}>
              {item.title}
            </Link>
          ) : (
            <span className={cn("font-medium", item.doneAt && "line-through")}>{item.title}</span>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          {when} · {countdown}
          {item.subtitle ? ` · ${item.subtitle}` : ""}
          {item.url ? (
            <>
              {" · "}
              <a href={item.url} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-4">
                link
              </a>
            </>
          ) : null}
        </p>
      </div>
      <DeadlineRowActions itemKey={item.key} done={Boolean(item.doneAt)} personalId={item.personalId} title={item.title} />
    </li>
  );
}

function MonthView({ items, tz, now, month, link }: { items: DeadlineItem[]; tz: string; now: Date; month: string; link: (e: Record<string, string>) => string }) {
  const local = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  const [y, m] = /^\d{4}-\d{2}$/.test(month) ? month.split("-").map(Number) : local(now).split("-").slice(0, 2).map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7;
  const key = (d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const byDay = new Map<string, DeadlineItem[]>();
  for (const i of items) {
    const k = local(i.dueAt);
    byDay.set(k, [...(byDay.get(k) ?? []), i]);
  }
  const prev = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  const today = local(now);
  return (
    <section aria-labelledby="month-title" className="grid gap-2">
      <div className="flex items-center justify-between">
        <Link href={link({ month: prev })} className="text-sm underline underline-offset-4">
          ← Previous
        </Link>
        <h2 id="month-title" className="font-medium">
          {new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(first)}
        </h2>
        <Link href={link({ month: next })} className="text-sm underline underline-offset-4">
          Next →
        </Link>
      </div>
      <div className="grid grid-cols-7 gap-1 text-xs" role="grid">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
          <div key={d} role="columnheader" className="px-1 py-1 font-medium text-muted-foreground">
            {d}
          </div>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <div key={`lead-${i}`} aria-hidden="true" />
        ))}
        {Array.from({ length: days }, (_, i) => {
          const k = key(i + 1);
          const list = byDay.get(k) ?? [];
          return (
            <div key={k} role="gridcell" className={cn("min-h-20 rounded-md border p-1", k === today && "border-primary")}>
              <span className="block text-muted-foreground">{i + 1}</span>
              <ul className="grid gap-0.5">
                {list.map((it) => (
                  <li key={it.key} className={cn("truncate rounded bg-primary/10 px-1", it.doneAt && "line-through opacity-60")} title={it.title}>
                    {it.href ? <Link href={it.href}>{it.title}</Link> : it.title}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </section>
  );
}
