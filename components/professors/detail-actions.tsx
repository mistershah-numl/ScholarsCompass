"use client";

import { Bookmark, Copy, Flag, Mail, Pencil, RefreshCw, Send, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Controller } from "react-hook-form";
import { Field } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import { Modal } from "@/components/forms/modal";
import { SubmitButton } from "@/components/forms/submit-button";
import { TagInput } from "@/components/forms/tag-input";
import { StatusSelect } from "@/components/professors/status-select";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import type { ActionResult } from "@/lib/forms/result";
import { useActionForm } from "@/lib/forms/use-action-form";
import { PRIORITY_GRADES, PROF_REPORT_REASONS, PROF_REPORT_REASON_LABELS, type OutreachStatus } from "@/lib/professors/constants";
import { addEmailSchema, markSentSchema, noteSchema, outreachUpdateSchema, profReportSchema, profSuggestSchema, replySchema, type OutreachUpdateInput } from "@/lib/professors/schemas";
import {
  addEmailAction,
  addNoteAction,
  deleteProfessorAction,
  markSentAction,
  recheckProfessorAction,
  recordReplyAction,
  reportProfessorAction,
  saveProfessorAction,
  setStatusAction,
  suggestProfCatalogAction,
  suggestProfEditAction,
  unsaveProfessorAction,
  updateOutreachAction,
} from "@/app/dashboard/professors/actions";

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

function Note({ note }: { note: { ok: boolean; text: string } | null }) {
  return note ? (
    <p role="status" className={note.ok ? "text-sm" : "text-sm text-destructive"}>
      {note.text}
    </p>
  ) : null;
}

export function ProfDetailActions({
  professorId,
  name,
  outreach,
  canDraft,
  isOwnPrivate,
  isCatalog,
  editableFields,
}: {
  professorId: string;
  name: string;
  outreach: { id: string; status: OutreachStatus } | null;
  canDraft: boolean;
  isOwnPrivate: boolean;
  isCatalog: boolean;
  editableFields: string[];
}) {
  const router = useRouter();
  const { pending, note, run } = useRun();
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {outreach ? (
          <StatusSelect outreachId={outreach.id} status={outreach.status} label={`Outreach status for ${name}`} />
        ) : (
          <Button disabled={pending} onClick={() => run(() => saveProfessorAction(professorId))}>
            <Bookmark aria-hidden="true" /> Save
          </Button>
        )}
        {canDraft ? (
          <Link href={`/dashboard/professors/${professorId}/email`} className={buttonVariants()}>
            <Mail aria-hidden="true" /> Write an email
          </Link>
        ) : null}
        <Button variant="outline" disabled={pending} onClick={() => run(() => recheckProfessorAction(professorId))}>
          <RefreshCw aria-hidden="true" /> Re-check
        </Button>
        {isOwnPrivate ? (
          <Link href={`/dashboard/professors/${professorId}/edit`} className={buttonVariants({ variant: "outline" })}>
            <Pencil aria-hidden="true" /> Edit
          </Link>
        ) : null}
        <ReportProblem professorId={professorId} />
        {isCatalog ? <SuggestEdit professorId={professorId} fields={editableFields} /> : null}
        {isOwnPrivate ? (
          <Button variant="ghost" disabled={pending} onClick={() => run(() => suggestProfCatalogAction(professorId))}>
            <Send aria-hidden="true" /> Suggest for catalog
          </Button>
        ) : null}
        {outreach ? (
          <Button
            variant="ghost"
            disabled={pending}
            onClick={() => {
              if (window.confirm("Remove from your list? Your notes, timeline and drafts for this professor stay only if you keep them; the timeline is deleted.")) run(() => unsaveProfessorAction(outreach.id));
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
              if (window.confirm("Delete this professor you added, with your outreach history for them? This can't be undone."))
                run(() => deleteProfessorAction(professorId), () => router.push("/dashboard/professors?tab=to_contact"));
            }}
          >
            <Trash2 aria-hidden="true" /> Delete
          </Button>
        ) : null}
      </div>
      <Note note={note} />
    </div>
  );
}

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      size="icon-sm"
      variant="ghost"
      aria-label={label}
      title={label}
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      <Copy aria-hidden="true" />
      <span className="sr-only" role="status">
        {done ? "Copied" : ""}
      </span>
    </Button>
  );
}

function ReportProblem({ professorId }: { professorId: string }) {
  const [open, setOpen] = useState(false);
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: profReportSchema,
    action: (v) => reportProfessorAction(professorId, v),
    defaultValues: { reason: "moved", note: "" },
    resetOnSuccess: true,
  });
  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      title="Report a problem"
      description="An administrator reviews every report. The record is flagged until then."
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
            {PROF_REPORT_REASONS.map((r) => (
              <option key={r} value={r}>
                {PROF_REPORT_REASON_LABELS[r]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="note" label="Details (optional)" description="A link to their new page helps.">
          <Textarea id="note" rows={3} {...form.register("note")} />
        </Field>
        <SubmitButton pending={pending}>Send report</SubmitButton>
      </form>
    </Modal>
  );
}

function SuggestEdit({ professorId, fields }: { professorId: string; fields: string[] }) {
  const [open, setOpen] = useState(false);
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: profSuggestSchema,
    action: (v) => suggestProfEditAction(professorId, v),
    defaultValues: { field: fields[0] ?? "university", value: "", sourceUrl: "" },
    resetOnSuccess: true,
  });
  const e = form.formState.errors;
  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      title="Suggest an edit"
      description="Catalog records are shared, so changes need a source. An administrator checks it before applying."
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

/** Add an address with the page that shows it; stored only if the page really has it. */
export function AddEmailForm({ professorId, defaultSource }: { professorId: string; defaultSource: string }) {
  const router = useRouter();
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: addEmailSchema,
    action: (v) => addEmailAction(professorId, v),
    defaultValues: { email: "", sourceUrl: defaultSource },
    resetOnSuccess: true,
    onSuccess: () => router.refresh(),
  });
  const e = form.formState.errors;
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-muted-foreground">Add an email from an official page</summary>
      <form onSubmit={onSubmit} className="mt-3 grid gap-3" noValidate>
        <FormAlert error={serverError} message={message} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="add-email" label="Email" error={e.email?.message}>
            <Input id="add-email" type="email" {...form.register("email")} />
          </Field>
          <Field id="add-email-source" label="Page where it appears" error={e.sourceUrl?.message}>
            <Input id="add-email-source" type="url" {...form.register("sourceUrl")} />
          </Field>
        </div>
        <p className="text-xs text-muted-foreground">The page is read now. The address is saved only if it appears there exactly as typed.</p>
        <div>
          <SubmitButton pending={pending} size="sm">
            Check and add
          </SubmitButton>
        </div>
      </form>
    </details>
  );
}

/** "My outreach": priority, follow-up date, next action, notes, replies and a manual Mark Sent. */
export function OutreachPanel({
  outreachId,
  professorId,
  defaults,
  emails,
  suggestNoResponse,
}: {
  outreachId: string;
  professorId: string;
  defaults: OutreachUpdateInput;
  emails: string[];
  suggestNoResponse: boolean;
}) {
  const router = useRouter();
  const { pending, note, run } = useRun();
  const { form, onSubmit, serverError, message, pending: saving } = useActionForm({
    schema: outreachUpdateSchema,
    action: (v) => updateOutreachAction(outreachId, v),
    defaultValues: defaults,
    onSuccess: () => router.refresh(),
  });
  const e = form.formState.errors;
  return (
    <div className="grid gap-6">
      {suggestNoResponse ? (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-primary/40 bg-primary/5 p-3 text-sm">
          <span>Three emails without a reply, the last over 30 days ago. Mark as no response?</span>
          <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => setStatusAction(outreachId, { status: "no_response", note: "" }))}>
            Mark no response
          </Button>
        </div>
      ) : null}
      <Note note={note} />
      <form onSubmit={onSubmit} className="grid gap-4" noValidate>
        <FormAlert error={serverError} message={message} />
        <div className="grid gap-4 sm:grid-cols-3">
          <Field id="priority" label="Priority">
            <NativeSelect id="priority" {...form.register("priority")}>
              <option value="">—</option>
              {PRIORITY_GRADES.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="followUpAt" label="Follow up on" error={e.followUpAt?.message}>
            <Input id="followUpAt" type="date" {...form.register("followUpAt")} />
          </Field>
          <Field id="nextAction" label="Next action">
            <Input id="nextAction" placeholder="e.g. Send transcript" {...form.register("nextAction")} />
          </Field>
        </div>
        <Field id="notes" label="Notes" description="Only you can see these.">
          <Textarea id="notes" rows={4} {...form.register("notes")} />
        </Field>
        <div>
          <SubmitButton pending={saving}>Save outreach details</SubmitButton>
        </div>
      </form>
      <div className="flex flex-wrap gap-2">
        <MarkSentDialog professorId={professorId} emails={emails} />
        <RecordReply outreachId={outreachId} />
        <AddNote outreachId={outreachId} />
      </div>
    </div>
  );
}

export function MarkSentDialog({
  professorId,
  emails,
  draft,
  onDone,
}: {
  professorId: string;
  emails: string[];
  draft?: { id: string; to: string; subject: string; body: string; attachments: string[] };
  onDone?: () => void;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: markSentSchema,
    action: (v) => markSentAction(professorId, v, draft?.id ?? null),
    defaultValues: { to: draft?.to ?? emails[0] ?? "", subject: draft?.subject ?? "", body: draft?.body ?? "", sentAt: "", attachments: draft?.attachments ?? [] },
    onSuccess: () => {
      setOpen(false);
      onDone?.();
      router.refresh();
    },
  });
  const e = form.formState.errors;
  return (
    <Modal
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o && draft) form.reset({ to: draft.to, subject: draft.subject, body: draft.body, sentAt: "", attachments: draft.attachments });
      }}
      title="Mark as sent"
      description="Record an email you sent from your own mail. A snapshot is kept in the timeline and a follow-up reminder is set."
      trigger={
        <Button variant={draft ? "default" : "outline"}>
          <Send aria-hidden="true" /> Mark sent
        </Button>
      }
    >
      <form onSubmit={onSubmit} className="grid gap-3" noValidate>
        <FormAlert error={serverError} message={message} />
        <Field id="ms-to" label="Sent to" error={e.to?.message}>
          <Input id="ms-to" type="email" list="ms-to-options" {...form.register("to")} />
          <datalist id="ms-to-options">
            {emails.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        </Field>
        <Field id="ms-sentAt" label="Sent at (leave empty for now)" error={e.sentAt?.message}>
          <Input id="ms-sentAt" type="datetime-local" {...form.register("sentAt")} />
        </Field>
        <Field id="ms-subject" label="Subject" error={e.subject?.message}>
          <Input id="ms-subject" {...form.register("subject")} />
        </Field>
        <Field id="ms-body" label="Email text" error={e.body?.message}>
          <Textarea id="ms-body" rows={6} {...form.register("body")} />
        </Field>
        <Field id="ms-attachments" label="Attachments (names only)">
          <Controller
            control={form.control}
            name="attachments"
            render={({ field }) => <TagInput id="ms-attachments" value={field.value ?? []} onChange={field.onChange} max={10} placeholder="e.g. CV.pdf" />}
          />
        </Field>
        <SubmitButton pending={pending}>Mark as sent</SubmitButton>
      </form>
    </Modal>
  );
}

function RecordReply({ outreachId }: { outreachId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: replySchema,
    action: (v) => recordReplyAction(outreachId, v),
    defaultValues: { at: "", summary: "", outcome: "replied" },
    resetOnSuccess: true,
    onSuccess: () => {
      setOpen(false);
      router.refresh();
    },
  });
  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      title="Record a reply"
      description="You choose the outcome; nothing is changed automatically."
      trigger={<Button variant="outline">Record a reply</Button>}
    >
      <form onSubmit={onSubmit} className="grid gap-3" noValidate>
        <FormAlert error={serverError} message={message} />
        <Field id="rr-outcome" label="Outcome">
          <NativeSelect id="rr-outcome" {...form.register("outcome")}>
            <option value="replied">Replied</option>
            <option value="meeting_offered">Meeting offered</option>
            <option value="positive">Positive</option>
            <option value="on_hold">On hold</option>
            <option value="declined">Declined</option>
            <option value="bounced">Bounced</option>
          </NativeSelect>
        </Field>
        <Field id="rr-at" label="Received on (leave empty for today)">
          <Input id="rr-at" type="date" {...form.register("at")} />
        </Field>
        <Field id="rr-summary" label="Summary (optional)">
          <Textarea id="rr-summary" rows={3} {...form.register("summary")} />
        </Field>
        <SubmitButton pending={pending}>Save reply</SubmitButton>
      </form>
    </Modal>
  );
}

function AddNote({ outreachId }: { outreachId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: noteSchema,
    action: (v) => addNoteAction(outreachId, v),
    defaultValues: { text: "" },
    resetOnSuccess: true,
    onSuccess: () => {
      setOpen(false);
      router.refresh();
    },
  });
  const e = form.formState.errors;
  return (
    <Modal open={open} onOpenChange={setOpen} title="Add to timeline" trigger={<Button variant="ghost">Add a timeline note</Button>}>
      <form onSubmit={onSubmit} className="grid gap-3" noValidate>
        <FormAlert error={serverError} message={message} />
        <Field id="note-text" label="Note" error={e.text?.message}>
          <Textarea id="note-text" rows={3} {...form.register("text")} />
        </Field>
        <SubmitButton pending={pending}>Add note</SubmitButton>
      </form>
    </Modal>
  );
}
