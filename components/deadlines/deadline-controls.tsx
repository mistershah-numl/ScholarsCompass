"use client";

import { Check, Copy, Undo2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Field } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import type { ActionResult } from "@/lib/forms/result";
import { useActionForm } from "@/lib/forms/use-action-form";
import { personalDeadlineSchema } from "@/lib/opportunities/schemas";
import { addDeadlineAction, deleteDeadlineAction, disableFeedAction, markDoneAction, regenerateFeedAction, snoozeAction } from "@/app/dashboard/deadlines/actions";

function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return {
    pending,
    error,
    run: (fn: () => Promise<ActionResult<unknown>>) =>
      start(async () => {
        const r = await fn();
        if (!r.ok) return setError(r.error);
        setError(null);
        router.refresh();
      }),
  };
}

export function DeadlineRowActions({ itemKey, done, personalId, title }: { itemKey: string; done: boolean; personalId: string | null; title: string }) {
  const { pending, error, run } = useRun();
  return (
    <span className="flex flex-wrap items-center gap-1">
      <Button size="sm" variant={done ? "ghost" : "outline"} disabled={pending} onClick={() => run(() => markDoneAction(itemKey, !done))} aria-label={done ? `Mark ${title} as not done` : `Mark ${title} as done`}>
        {done ? <Undo2 aria-hidden="true" /> : <Check aria-hidden="true" />}
        {done ? "Undo" : "Done"}
      </Button>
      {!done ? (
        <>
          <label htmlFor={`snooze-${itemKey}`} className="sr-only">
            Snooze {title}
          </label>
          <NativeSelect
            id={`snooze-${itemKey}`}
            className="h-8 w-28 text-xs"
            defaultValue=""
            disabled={pending}
            onChange={(e) => {
              const days = Number(e.target.value);
              if (e.target.value !== "") run(() => snoozeAction(itemKey, days));
            }}
          >
            <option value="">Snooze…</option>
            <option value="1">1 day</option>
            <option value="3">3 days</option>
            <option value="7">1 week</option>
            <option value="0">No snooze</option>
          </NativeSelect>
        </>
      ) : null}
      {personalId ? (
        <Button
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={() => {
            if (window.confirm(`Delete "${title}"?`)) run(() => deleteDeadlineAction(personalId));
          }}
        >
          Delete
        </Button>
      ) : null}
      {error ? (
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
      ) : null}
    </span>
  );
}

export function AddDeadlineForm() {
  const router = useRouter();
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: personalDeadlineSchema,
    action: addDeadlineAction,
    defaultValues: { title: "", date: "", time: "", url: "" },
    resetOnSuccess: true,
    onSuccess: () => router.refresh(),
  });
  const e = form.formState.errors;
  return (
    <form onSubmit={onSubmit} className="grid gap-3" noValidate>
      <FormAlert error={serverError} message={message} />
      <Field id="dl-title" label="Title" error={e.title?.message}>
        <Input id="dl-title" placeholder="e.g. Ask Prof. X for a reference letter" {...form.register("title")} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field id="dl-date" label="Date" error={e.date?.message}>
          <Input id="dl-date" type="date" {...form.register("date")} />
        </Field>
        <Field id="dl-time" label="Time (optional)" error={e.time?.message}>
          <Input id="dl-time" type="time" {...form.register("time")} />
        </Field>
      </div>
      <Field id="dl-url" label="Link (optional)" error={e.url?.message}>
        <Input id="dl-url" type="url" placeholder="https://" {...form.register("url")} />
      </Field>
      <div>
        <SubmitButton pending={pending}>Add deadline</SubmitButton>
      </div>
    </form>
  );
}

export function CalendarFeedCard({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const [url, setUrl] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  return (
    <div className="grid gap-3 text-sm">
      <p className="text-muted-foreground">
        Subscribe from Google Calendar, Apple Calendar or Outlook. Anyone with the link can see your deadline titles, so keep it private. The link is shown once; making a new one turns
        the old one off.
      </p>
      {url ? (
        <div className="flex gap-2">
          <label htmlFor="feed-url" className="sr-only">
            Calendar link
          </label>
          <Input id="feed-url" readOnly value={url} onFocus={(e) => e.target.select()} />
          <Button
            type="button"
            variant="outline"
            onClick={async () => {
              await navigator.clipboard.writeText(url);
              setCopied(true);
            }}
          >
            <Copy aria-hidden="true" />
            {copied ? "Copied" : "Copy"}
          </Button>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          disabled={pending}
          onClick={() =>
            start(async () => {
              if (enabled && !window.confirm("Make a new link? The current one stops working.")) return;
              const r = await regenerateFeedAction();
              if (r.ok) {
                setUrl(r.data.url);
                setCopied(false);
              }
              setNote(r.ok ? (r.message ?? null) : r.error);
              router.refresh();
            })
          }
        >
          {enabled ? "Make a new private link" : "Create a private link"}
        </Button>
        {enabled ? (
          <Button
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await disableFeedAction();
                setUrl(null);
                setNote(r.ok ? (r.message ?? null) : r.error);
                router.refresh();
              })
            }
          >
            Turn off
          </Button>
        ) : null}
      </div>
      {note ? <p role="status">{note}</p> : null}
    </div>
  );
}
