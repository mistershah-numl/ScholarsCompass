"use client";

import { Check, ExternalLink, Loader2, Search, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Controller } from "react-hook-form";
import { Field } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import { SubmitButton } from "@/components/forms/submit-button";
import { TagInput } from "@/components/forms/tag-input";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { useActionForm } from "@/lib/forms/use-action-form";
import type { ActionResult } from "@/lib/forms/result";
import {
  DISMISS_REASONS,
  DISMISS_REASON_LABELS,
  FUNDING_TYPE_LABELS,
  OPEN_STATE_LABELS,
  OPPORTUNITY_TYPES,
  OPPORTUNITY_TYPE_LABELS,
  SKIP_REASON_LABELS,
  type FundingType,
  type OpenState,
  type OpportunityType,
  type SkipReason,
} from "@/lib/opportunities/constants";
import { countdownLabel, daysUntil } from "@/lib/opportunities/dates";
import { runRequestSchema, type RunRequestInput } from "@/lib/opportunities/schemas";
import { COUNTRY_OPTIONS, countryName } from "@/lib/profile/reference";
import { cn } from "@/lib/utils";
import { bulkResultsAction, cancelRunAction, dismissResultAction, saveResultAction, startRunAction } from "@/app/dashboard/opportunities/actions";

export type ClientResult = {
  title: string;
  type: string;
  institution: string | null;
  country: string | null;
  city: string | null;
  summary: string | null;
  fundingType: string;
  stipend: string | null;
  openState: OpenState;
  nextDeadline: string | null;
  sourceUrl: string;
  sources: { url: string; quote: string; field: string; checkedAt: string }[];
  fit: { grade: "A" | "B" | "C"; score: number; reasons: string[] };
  existingId: string | null;
  savedId: string | null;
  dismissed: boolean;
};

export type ClientRun = {
  id: string;
  status: string;
  mode: string;
  error: string | null;
  createdAt: string;
  progress: { step: string; steps: { name: string; label: string; status: string }[]; counts: Record<string, number> } | null;
  results: ClientResult[];
  skipped: { reason: SkipReason; title?: string; url: string; detail?: string }[];
};

const ACTIVE = ["queued", "running", "cancelling"];

export function DiscoverPanel({
  defaults,
  run,
  blockedReason,
  nowIso,
}: {
  defaults: RunRequestInput;
  run: ClientRun | null;
  blockedReason: string | null;
  nowIso: string;
}) {
  const router = useRouter();
  const [activeId, setActiveId] = useState<string | null>(run && ACTIVE.includes(run.status) ? run.id : null);
  const [live, setLive] = useState<ClientRun["progress"]>(run?.progress ?? null);
  const [liveStatus, setLiveStatus] = useState<string | null>(run?.status ?? null);
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: runRequestSchema,
    action: startRunAction,
    defaultValues: defaults,
    onSuccess: ({ data }) => {
      setActiveId(data.runId);
      setLiveStatus("queued");
      setLive(null);
    },
  });

  useEffect(() => {
    if (!activeId) return;
    let stopped = false;
    const tick = async () => {
      try {
        const res = await fetch(`/api/runs/${activeId}`, { cache: "no-store" });
        if (!res.ok || stopped) return;
        const body = (await res.json()) as { status: string; progress: ClientRun["progress"] };
        setLive(body.progress);
        setLiveStatus(body.status);
        if (!ACTIVE.includes(body.status)) {
          stopped = true;
          setActiveId(null);
          router.refresh();
        }
      } catch {
        /* keep polling */
      }
    };
    const timer = setInterval(tick, 2000);
    void tick();
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [activeId, router]);

  const e = form.formState.errors;
  const mode = form.watch("mode");
  return (
    <div className="grid gap-6">
      {blockedReason ? (
        <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">{blockedReason}</p>
      ) : activeId ? (
        <RunProgress progress={live} status={liveStatus} runId={activeId} />
      ) : (
        <form onSubmit={onSubmit} className="grid gap-4 rounded-xl border p-4" noValidate>
          <FormAlert error={serverError} message={message} />
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">Mode</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {(
                [
                  ["quick", "Quick", "About 10 searches and up to 15 official pages. A few minutes."],
                  ["deep", "Deep", "About 30 searches and up to 40 official pages. Slower, more thorough."],
                ] as const
              ).map(([value, label, help]) => (
                <label key={value} className="flex cursor-pointer items-start gap-2 rounded-lg border p-3 text-sm has-checked:border-primary has-checked:bg-primary/5">
                  <input type="radio" value={value} className="mt-0.5 accent-[var(--primary)]" {...form.register("mode")} />
                  <span>
                    <span className="block font-medium">{label}</span>
                    <span className="text-muted-foreground">{help}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <Field id="hint" label="Hint (optional)" description='For example "focus on Québec, blockchain security".' error={e.hint?.message}>
            <Input id="hint" maxLength={300} {...form.register("hint")} />
          </Field>
          <div className="grid gap-4 md:grid-cols-2">
            <Field id="countries" label="Countries for this run" description="Prefilled from your goals." error={e.countries?.message as string | undefined}>
              <Controller
                control={form.control}
                name="countries"
                render={({ field }) => <TagInput id="countries" value={field.value ?? []} onChange={field.onChange} options={COUNTRY_OPTIONS} max={20} placeholder="Type a country" />}
              />
            </Field>
            <Field id="topics" label="Topics for this run" description="Prefilled from your goals." error={e.topics?.message as string | undefined}>
              <Controller control={form.control} name="topics" render={({ field }) => <TagInput id="topics" value={field.value ?? []} onChange={field.onChange} max={15} placeholder="Add a topic" />} />
            </Field>
          </div>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">Types (leave empty for all)</legend>
            <div className="flex flex-wrap gap-2">
              {OPPORTUNITY_TYPES.map((t) => (
                <label key={t} className="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm has-checked:border-primary has-checked:bg-primary/5">
                  <input type="checkbox" value={t} className="accent-[var(--primary)]" {...form.register("types")} />
                  {OPPORTUNITY_TYPE_LABELS[t]}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="flex flex-wrap items-center gap-3">
            <SubmitButton pending={pending}>
              <Search aria-hidden="true" />
              Find opportunities
            </SubmitButton>
            <p className="text-xs text-muted-foreground">
              {mode === "deep" ? "Deep" : "Quick"} runs use the site&apos;s AI and web-search keys (or yours). Only pages that show open dates are returned.
            </p>
          </div>
        </form>
      )}

      {run && !ACTIVE.includes(run.status) ? <RunResults run={run} nowIso={nowIso} /> : null}
    </div>
  );
}

function RunProgress({ progress, status, runId }: { progress: ClientRun["progress"]; status: string | null; runId: string }) {
  const [pending, start] = useTransition();
  const [note, setNote] = useState<string | null>(null);
  const c = progress?.counts ?? {};
  return (
    <section aria-labelledby="progress-title" className="grid gap-4 rounded-xl border border-primary/40 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="progress-title" className="flex items-center gap-2 font-medium">
          <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
          {status === "cancelling" ? "Stopping…" : "Discovery is running"}
        </h2>
        <Button
          variant="outline"
          size="sm"
          disabled={pending || status === "cancelling"}
          onClick={() =>
            start(async () => {
              const r = await cancelRunAction(runId);
              setNote(r.ok ? (r.message ?? null) : r.error);
            })
          }
        >
          Cancel
        </Button>
      </div>
      <ol className="grid gap-1.5 text-sm">
        {(progress?.steps ?? []).map((s) => (
          <li key={s.name} className={cn("flex items-center gap-2", s.status === "pending" && "text-muted-foreground")}>
            {s.status === "done" ? (
              <Check className="size-4 text-primary" aria-hidden="true" />
            ) : s.status === "active" ? (
              <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            ) : (
              <span className="size-4" aria-hidden="true" />
            )}
            {s.label}
            <span className="sr-only">({s.status})</span>
          </li>
        ))}
      </ol>
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {c.queries ?? 0} searches · {c.urls ?? 0} links found · {c.pagesRead ?? 0} pages read · {c.verified ?? 0} verified · {c.skipped ?? 0} skipped
      </p>
      <p className="text-xs text-muted-foreground">You can leave this page. You&apos;ll get a notification when it&apos;s done.</p>
      {note ? <p className="text-sm">{note}</p> : null}
    </section>
  );
}

function useAction() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = (fn: () => Promise<ActionResult<unknown>>) =>
    start(async () => {
      const r = await fn();
      setMsg(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error });
      if (r.ok) router.refresh();
    });
  return { pending, msg, run };
}

function RunResults({ run, nowIso }: { run: ClientRun; nowIso: string }) {
  const now = new Date(nowIso);
  const [selected, setSelected] = useState<number[]>([]);
  const { pending, msg, run: act } = useAction();
  const visible = run.results.map((r, i) => ({ r, i })).filter(({ r }) => !r.dismissed);
  const selectable = visible.filter(({ r }) => !r.savedId).map(({ i }) => i);
  const skippedBy = run.skipped.reduce<Record<string, typeof run.skipped>>((acc, s) => ((acc[s.reason] ??= []).push(s), acc), {});

  return (
    <section aria-labelledby="results-title" className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="results-title" className="font-heading text-lg font-semibold">
            {run.status === "done" ? "Latest results" : run.status === "cancelled" ? "Results so far (run cancelled)" : "Last run failed"}
          </h2>
          <p className="text-sm text-muted-foreground">
            {new Date(run.createdAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })} · {run.mode} ·{" "}
            <Link href={`/dashboard/opportunities/runs/${run.id}`} className="underline underline-offset-4">
              research report
            </Link>
          </p>
        </div>
        {selectable.length ? (
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="accent-[var(--primary)]"
                checked={selected.length === selectable.length && selectable.length > 0}
                onChange={(ev) => setSelected(ev.target.checked ? selectable : [])}
              />
              Select all
            </label>
            <Button size="sm" disabled={!selected.length || pending} onClick={() => act(() => bulkResultsAction(run.id, selected, "save").finally(() => setSelected([])))}>
              Save selected
            </Button>
            <Button size="sm" variant="outline" disabled={!selected.length || pending} onClick={() => act(() => bulkResultsAction(run.id, selected, "dismiss").finally(() => setSelected([])))}>
              Dismiss selected
            </Button>
          </div>
        ) : null}
      </div>
      {run.error ? (
        <p role="alert" className="rounded-lg border border-destructive/40 p-3 text-sm text-destructive">
          {run.error}
        </p>
      ) : null}
      {msg ? (
        <p role="status" className={cn("text-sm", msg.ok ? "text-foreground" : "text-destructive")}>
          {msg.text}
        </p>
      ) : null}
      {visible.length === 0 ? (
        <p className="rounded-lg border p-6 text-center text-sm text-muted-foreground">
          {run.status === "done"
            ? "No open opportunities with quoted dates were found this time. Try Deep mode, other countries or a hint, or check the research report to see what was skipped."
            : "No results."}
        </p>
      ) : (
        <ul className="grid gap-3">
          {visible.map(({ r, i }) => (
            <ResultCard
              key={i}
              r={r}
              now={now}
              selected={selected.includes(i)}
              onSelect={(on) => setSelected((s) => (on ? [...s, i] : s.filter((x) => x !== i)))}
              onSave={() => act(() => saveResultAction(run.id, i))}
              onDismiss={(reason) => act(() => dismissResultAction(run.id, i, { reason }))}
              pending={pending}
            />
          ))}
        </ul>
      )}
      {run.skipped.length ? (
        <details className="rounded-lg border p-3 text-sm">
          <summary className="cursor-pointer font-medium">
            Skipped: {run.skipped.length} ({Object.entries(skippedBy).map(([k, v]) => `${v.length} ${SKIP_REASON_LABELS[k as SkipReason].toLowerCase()}`).join(", ")})
          </summary>
          <ul className="mt-2 grid gap-1">
            {run.skipped.slice(0, 200).map((s, idx) => (
              <li key={idx} className="break-words text-muted-foreground">
                <span className="font-medium text-foreground">{SKIP_REASON_LABELS[s.reason]}:</span> {s.title ? `${s.title} · ` : ""}
                <a href={s.url} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-4">
                  {safeHost(s.url)}
                </a>
                {s.detail ? ` · ${s.detail}` : ""}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}

function safeHost(url: string) {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

function ResultCard({
  r,
  now,
  selected,
  onSelect,
  onSave,
  onDismiss,
  pending,
}: {
  r: ClientResult;
  now: Date;
  selected: boolean;
  onSelect: (on: boolean) => void;
  onSave: () => void;
  onDismiss: (reason: string) => void;
  pending: boolean;
}) {
  const [reason, setReason] = useState("");
  const next = r.nextDeadline ? new Date(r.nextDeadline) : null;
  const titleId = `result-${r.sourceUrl}-${r.title}`.replace(/[^a-z0-9]+/gi, "-");
  return (
    <li className="grid gap-3 rounded-xl border p-4" aria-labelledby={titleId}>
      <div className="flex items-start gap-3">
        {!r.savedId ? (
          <input type="checkbox" aria-label={`Select ${r.title}`} className="mt-1.5 accent-[var(--primary)]" checked={selected} onChange={(ev) => onSelect(ev.target.checked)} />
        ) : null}
        <div className="grid min-w-0 flex-1 gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={r.fit.grade === "A" ? "default" : "outline"}>Fit {r.fit.grade}</Badge>
            <Badge variant={r.openState === "closing_soon" ? "default" : "secondary"}>{OPEN_STATE_LABELS[r.openState]}</Badge>
            <span className="text-xs text-muted-foreground">{OPPORTUNITY_TYPE_LABELS[r.type as OpportunityType] ?? r.type}</span>
          </div>
          <h3 id={titleId} className="font-medium">
            {r.existingId ? (
              <Link href={`/dashboard/opportunities/${r.existingId}`} className="underline-offset-4 hover:underline">
                {r.title}
              </Link>
            ) : (
              r.title
            )}
          </h3>
          <p className="text-sm text-muted-foreground">
            {[r.institution, [r.city, r.country ? countryName(r.country) : null].filter(Boolean).join(", ")].filter(Boolean).join(" · ")}
          </p>
        </div>
      </div>
      {r.summary ? <p className="text-sm">{r.summary}</p> : null}
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {next ? (
          <span className={daysUntil(next, now) < 7 ? "font-medium text-destructive" : ""}>
            Next deadline {countdownLabel(next, now)} ({next.toLocaleDateString("en-GB", { dateStyle: "medium" })})
          </span>
        ) : (
          <span>Rolling or opening later</span>
        )}
        <span>{FUNDING_TYPE_LABELS[r.fundingType as FundingType] ?? r.fundingType}</span>
        {r.stipend ? <span>Stipend {r.stipend}</span> : null}
      </div>
      {r.fit.reasons.length ? (
        <p className="text-sm">
          <span className="font-medium">Why this fits you: </span>
          {r.fit.reasons.join("; ")}.
        </p>
      ) : null}
      <details className="text-sm">
        <summary className="cursor-pointer text-muted-foreground">Evidence ({r.sources.length} quotes)</summary>
        <ul className="mt-2 grid gap-2">
          {r.sources.slice(0, 12).map((s, idx) => (
            <li key={idx} className="border-l-2 pl-3">
              <q className="italic">{s.quote}</q>
              <span className="block text-xs text-muted-foreground">
                {s.field} ·{" "}
                <a href={s.url} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-4">
                  {safeHost(s.url)}
                </a>{" "}
                · checked {new Date(s.checkedAt).toLocaleDateString("en-GB")}
              </span>
            </li>
          ))}
        </ul>
      </details>
      <div className="flex flex-wrap items-center gap-2">
        {r.savedId ? (
          <Link href={`/dashboard/opportunities/${r.existingId}`} className={buttonVariants({ size: "sm", variant: "secondary" })}>
            <Check aria-hidden="true" /> Saved · open
          </Link>
        ) : (
          <Button size="sm" onClick={onSave} disabled={pending}>
            Save
          </Button>
        )}
        <a href={r.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className={buttonVariants({ size: "sm", variant: "outline" })}>
          <ExternalLink aria-hidden="true" /> Official page
        </a>
        {!r.savedId ? (
          <span className="ml-auto flex items-center gap-2">
            <label className="sr-only" htmlFor={`${titleId}-reason`}>
              Reason for dismissing
            </label>
            <NativeSelect id={`${titleId}-reason`} value={reason} onChange={(ev) => setReason(ev.target.value)} className="h-8 text-xs">
              <option value="">No reason</option>
              {DISMISS_REASONS.map((d) => (
                <option key={d} value={d}>
                  {DISMISS_REASON_LABELS[d]}
                </option>
              ))}
            </NativeSelect>
            <Button size="sm" variant="ghost" onClick={() => onDismiss(reason)} disabled={pending}>
              <X aria-hidden="true" /> Dismiss
            </Button>
          </span>
        ) : null}
      </div>
    </li>
  );
}
