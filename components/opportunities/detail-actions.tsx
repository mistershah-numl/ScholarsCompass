"use client";

import { Bookmark, ExternalLink, Flag, Pencil, RefreshCw, Send, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Field } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import { Modal } from "@/components/forms/modal";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import type { ActionResult } from "@/lib/forms/result";
import { useActionForm } from "@/lib/forms/use-action-form";
import { APPLICATION_STATUSES, APPLICATION_STATUS_LABELS, PROBLEM_REASONS, PROBLEM_REASON_LABELS, type ApplicationStatus } from "@/lib/opportunities/constants";
import { problemReportSchema, suggestEditSchema } from "@/lib/opportunities/schemas";
import {
  deleteOpportunityAction,
  moveAction,
  recheckAction,
  reportProblemAction,
  saveOpportunityAction,
  suggestCatalogAction,
  suggestEditAction,
  unsaveAction,
} from "@/app/dashboard/opportunities/actions";

function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  return {
    pending,
    note,
    run: (fn: () => Promise<ActionResult<unknown>>, after?: () => void) =>
      start(async () => {
        const r = await fn();
        setNote(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error });
        if (r.ok) {
          after?.();
          router.refresh();
        }
      }),
  };
}

export function DetailActions({
  opportunityId,
  saved,
  applyUrl,
  isOwnPrivate,
  isCatalog,
  editableFields,
}: {
  opportunityId: string;
  saved: { id: string; status: ApplicationStatus } | null;
  applyUrl: string;
  isOwnPrivate: boolean;
  isCatalog: boolean;
  editableFields: string[];
}) {
  const router = useRouter();
  const { pending, note, run } = useRun();
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {saved ? (
          <>
            <label htmlFor="status" className="sr-only">
              Application status
            </label>
            <NativeSelect
              id="status"
              defaultValue={saved.status}
              disabled={pending}
              className="h-9 w-44"
              onChange={(ev) => run(() => moveAction(saved.id, { status: ev.target.value }))}
            >
              {APPLICATION_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {APPLICATION_STATUS_LABELS[s]}
                </option>
              ))}
            </NativeSelect>
          </>
        ) : (
          <Button disabled={pending} onClick={() => run(() => saveOpportunityAction(opportunityId))}>
            <Bookmark aria-hidden="true" /> Save
          </Button>
        )}
        <a href={applyUrl} target="_blank" rel="noopener noreferrer nofollow" className={buttonVariants({ variant: "outline" })}>
          <ExternalLink aria-hidden="true" /> Open application
        </a>
        <Button variant="outline" disabled={pending} onClick={() => run(() => recheckAction(opportunityId))}>
          <RefreshCw aria-hidden="true" /> Re-check link
        </Button>
        {isOwnPrivate ? (
          <Link href={`/dashboard/opportunities/${opportunityId}/edit`} className={buttonVariants({ variant: "outline" })}>
            <Pencil aria-hidden="true" /> Edit
          </Link>
        ) : null}
        <ReportProblem opportunityId={opportunityId} />
        {isCatalog ? <SuggestEdit opportunityId={opportunityId} fields={editableFields} /> : null}
        {isOwnPrivate ? (
          <Button variant="ghost" disabled={pending} onClick={() => run(() => suggestCatalogAction(opportunityId))}>
            <Send aria-hidden="true" /> Suggest for catalog
          </Button>
        ) : null}
        {saved ? (
          <Button
            variant="ghost"
            disabled={pending}
            onClick={() => {
              if (window.confirm("Remove from your applications? Your notes and checklist for it are deleted.")) run(() => unsaveAction(saved.id));
            }}
          >
            Unsave
          </Button>
        ) : null}
        {isOwnPrivate ? (
          <Button
            variant="ghost"
            className="text-destructive"
            disabled={pending}
            onClick={() => {
              if (window.confirm("Delete this opportunity you added? This can't be undone.")) run(() => deleteOpportunityAction(opportunityId), () => router.push("/dashboard/opportunities?tab=saved"));
            }}
          >
            <Trash2 aria-hidden="true" /> Delete
          </Button>
        ) : null}
      </div>
      {note ? (
        <p role="status" className={note.ok ? "text-sm" : "text-sm text-destructive"}>
          {note.text}
        </p>
      ) : null}
    </div>
  );
}

function ReportProblem({ opportunityId }: { opportunityId: string }) {
  const [open, setOpen] = useState(false);
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: problemReportSchema,
    action: (v) => reportProblemAction(opportunityId, v),
    defaultValues: { reason: "wrong_deadline", note: "" },
    resetOnSuccess: true,
  });
  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      title="Report a problem"
      description="An administrator reviews every report. The item is flagged until then."
      trigger={
        <Button variant="ghost">
          <Flag aria-hidden="true" /> Report a problem
        </Button>
      }
    >
      <form onSubmit={onSubmit} className="grid gap-3" noValidate>
        <FormAlert error={serverError} message={message} />
        <Field id="reason" label="What's wrong?">
          <NativeSelect id="reason" {...form.register("reason")}>
            {PROBLEM_REASONS.map((r) => (
              <option key={r} value={r}>
                {PROBLEM_REASON_LABELS[r]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="note" label="Details (optional)">
          <Textarea id="note" rows={3} {...form.register("note")} />
        </Field>
        <SubmitButton pending={pending}>Send report</SubmitButton>
      </form>
    </Modal>
  );
}

function SuggestEdit({ opportunityId, fields }: { opportunityId: string; fields: string[] }) {
  const [open, setOpen] = useState(false);
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: suggestEditSchema,
    action: (v) => suggestEditAction(opportunityId, v),
    defaultValues: { field: fields[0] ?? "title", value: "", sourceUrl: "" },
    resetOnSuccess: true,
  });
  const e = form.formState.errors;
  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      title="Suggest an edit"
      description="Catalog items are shared, so changes need a source. An administrator checks it before applying."
      trigger={
        <Button variant="ghost">
          <Pencil aria-hidden="true" /> Suggest an edit
        </Button>
      }
    >
      <form onSubmit={onSubmit} className="grid gap-3" noValidate>
        <FormAlert error={serverError} message={message} />
        <Field id="field" label="Field">
          <NativeSelect id="field" {...form.register("field")}>
            {fields.map((f) => (
              <option key={f} value={f}>
                {f.replace(/([A-Z])/g, " $1").toLowerCase()}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="value" label="Correct value" error={e.value?.message}>
          <Textarea id="value" rows={2} {...form.register("value")} />
        </Field>
        <Field id="sourceUrl" label="Source link" error={e.sourceUrl?.message} description="An official page that states the correct value.">
          <Input id="sourceUrl" type="url" placeholder="https://" {...form.register("sourceUrl")} />
        </Field>
        <SubmitButton pending={pending}>Send suggestion</SubmitButton>
      </form>
    </Modal>
  );
}
