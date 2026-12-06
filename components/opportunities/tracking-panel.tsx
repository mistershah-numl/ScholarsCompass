"use client";

import { Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Field } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { useActionForm } from "@/lib/forms/use-action-form";
import { PRIORITIES } from "@/lib/opportunities/constants";
import { trackingSchema, type TrackingInput } from "@/lib/opportunities/schemas";
import { checklistAction, updateTrackingAction } from "@/app/dashboard/opportunities/actions";

/** "My application" (SPEC §F.7): private tracking fields and the document checklist. */
export function TrackingPanel({ savedId, defaults, checklist }: { savedId: string; defaults: TrackingInput; checklist: { label: string; done: boolean }[] }) {
  const router = useRouter();
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: trackingSchema,
    action: (v) => updateTrackingAction(savedId, v),
    defaultValues: defaults,
    onSuccess: () => router.refresh(),
  });
  const e = form.formState.errors;
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
      <form onSubmit={onSubmit} className="grid gap-4" noValidate>
        <FormAlert error={serverError} message={message} />
        <div className="grid gap-4 sm:grid-cols-3">
          <Field id="priority" label="Priority">
            <NativeSelect id="priority" className="capitalize" {...form.register("priority")}>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="personalDeadline" label="My own deadline" error={e.personalDeadline?.message}>
            <Input id="personalDeadline" type="date" {...form.register("personalDeadline")} />
          </Field>
          <Field id="applicationRef" label="Application ID">
            <Input id="applicationRef" {...form.register("applicationRef")} />
          </Field>
          <Field id="submittedAt" label="Submitted on">
            <Input id="submittedAt" type="date" {...form.register("submittedAt")} />
          </Field>
          <Field id="decisionAt" label="Decision on">
            <Input id="decisionAt" type="date" {...form.register("decisionAt")} />
          </Field>
          <Field id="outcome" label="Outcome">
            <Input id="outcome" placeholder="e.g. Admitted with funding" {...form.register("outcome")} />
          </Field>
        </div>
        <Field id="notes" label="Notes" description="Only you can see these.">
          <Textarea id="notes" rows={6} {...form.register("notes")} />
        </Field>
        <div>
          <SubmitButton pending={pending}>Save application details</SubmitButton>
        </div>
      </form>
      <Checklist savedId={savedId} initial={checklist} />
    </div>
  );
}

function Checklist({ savedId, initial }: { savedId: string; initial: { label: string; done: boolean }[] }) {
  const router = useRouter();
  const [items, setItems] = useState(initial);
  const [draft, setDraft] = useState("");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const persist = (next: { label: string; done: boolean }[]) => {
    const before = items;
    setItems(next);
    start(async () => {
      const r = await checklistAction(savedId, { items: next });
      if (!r.ok) {
        setItems(before);
        setError(r.error);
        return;
      }
      setError(null);
      router.refresh();
    });
  };
  const done = items.filter((i) => i.done).length;
  return (
    <section aria-labelledby="checklist-title" className="grid content-start gap-3 rounded-xl border p-4">
      <h3 id="checklist-title" className="font-medium">
        Documents checklist{" "}
        <span className="text-sm font-normal text-muted-foreground">
          ({done}/{items.length})
        </span>
      </h3>
      {items.length === 0 ? <p className="text-sm text-muted-foreground">No items yet.</p> : null}
      <ul className="grid gap-1.5">
        {items.map((item, i) => (
          <li key={`${item.label}-${i}`} className="flex items-center gap-2 text-sm">
            <input
              id={`check-${i}`}
              type="checkbox"
              className="accent-[var(--primary)]"
              checked={item.done}
              disabled={pending}
              onChange={(ev) => persist(items.map((x, j) => (j === i ? { ...x, done: ev.target.checked } : x)))}
            />
            <label htmlFor={`check-${i}`} className={item.done ? "flex-1 text-muted-foreground line-through" : "flex-1"}>
              {item.label}
            </label>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${item.label}`} disabled={pending} onClick={() => persist(items.filter((_, j) => j !== i))}>
              <Trash2 aria-hidden="true" />
            </Button>
          </li>
        ))}
      </ul>
      <form
        className="flex gap-2"
        onSubmit={(ev) => {
          ev.preventDefault();
          const label = draft.trim();
          if (!label) return;
          persist([...items, { label: label.slice(0, 120), done: false }]);
          setDraft("");
        }}
      >
        <label htmlFor="new-check" className="sr-only">
          New checklist item
        </label>
        <Input id="new-check" value={draft} onChange={(ev) => setDraft(ev.target.value)} placeholder="Add an item" maxLength={120} />
        <Button type="submit" variant="outline" size="icon" aria-label="Add item" disabled={pending || items.length >= 40}>
          <Plus aria-hidden="true" />
        </Button>
      </form>
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </section>
  );
}
