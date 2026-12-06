"use client";

import { Copy, Mail, Sparkles, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Controller } from "react-hook-form";
import { Field } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import { Modal } from "@/components/forms/modal";
import { SubmitButton } from "@/components/forms/submit-button";
import { TagInput } from "@/components/forms/tag-input";
import { MarkSentDialog } from "@/components/professors/detail-actions";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { useActionForm } from "@/lib/forms/use-action-form";
import { DRAFT_LENGTHS, DRAFT_LENGTH_WORDS, DRAFT_PURPOSES, DRAFT_PURPOSE_LABELS, type DraftPurpose } from "@/lib/professors/constants";
import { draftRequestSchema, type DraftRequestInput } from "@/lib/professors/schemas";
import { mailtoLink, spamHints, wordCount } from "@/lib/professors/text";
import { deleteDraftAction, generateDraftAction, rewriteDraftAction, updateDraftAction } from "@/app/dashboard/professors/actions";

export function DraftRequestForm({
  professorId,
  emails,
  opportunities,
  defaultPurpose,
}: {
  professorId: string;
  emails: string[];
  opportunities: { id: string; title: string }[];
  defaultPurpose: DraftPurpose;
}) {
  const router = useRouter();
  const [confirm, setConfirm] = useState<string | null>(null);
  const defaults: DraftRequestInput = { purpose: defaultPurpose, language: "English", length: "short", to: emails[0] ?? "", points: [], attachments: [], opportunityId: "", confirmDoNotEmail: false };
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: draftRequestSchema,
    action: (v) => generateDraftAction(professorId, v),
    defaultValues: defaults,
    onSuccess: ({ data }) => {
      if ("confirm" in data) {
        setConfirm(data.confirm);
        return;
      }
      router.push(`/dashboard/professors/${professorId}/email?draft=${data.draftId}`);
    },
  });
  return (
    <form onSubmit={onSubmit} className="grid gap-4 rounded-xl border p-4" noValidate>
      <FormAlert error={serverError} message={confirm ? null : message} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="purpose" label="Purpose">
          <NativeSelect id="purpose" {...form.register("purpose")}>
            {DRAFT_PURPOSES.map((p) => (
              <option key={p} value={p}>
                {DRAFT_PURPOSE_LABELS[p]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="to" label="To">
          <NativeSelect id="to" {...form.register("to")}>
            {emails.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="language" label="Language">
          <Input id="language" {...form.register("language")} />
        </Field>
        <Field id="length" label="Length">
          <NativeSelect id="length" {...form.register("length")}>
            {DRAFT_LENGTHS.map((l) => (
              <option key={l} value={l}>
                {l === "short" ? "Short" : "Standard"} (about {DRAFT_LENGTH_WORDS[l]} words)
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>
      {opportunities.length ? (
        <Field id="opportunityId" label="About an opportunity (optional)">
          <NativeSelect id="opportunityId" {...form.register("opportunityId")}>
            <option value="">None</option>
            {opportunities.map((o) => (
              <option key={o.id} value={o.id}>
                {o.title}
              </option>
            ))}
          </NativeSelect>
        </Field>
      ) : null}
      <Field id="points" label="Points to mention (optional)" description="Short facts about you, in your words. Nothing else about you is invented.">
        <Controller control={form.control} name="points" render={({ field }) => <TagInput id="points" value={field.value ?? []} onChange={field.onChange} max={8} placeholder="e.g. Thesis on LoRa security" />} />
      </Field>
      <Field id="attachments" label="Attachments to mention (optional)">
        <Controller control={form.control} name="attachments" render={({ field }) => <TagInput id="attachments" value={field.value ?? []} onChange={field.onChange} max={8} placeholder="e.g. CV" />} />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton pending={pending}>
          <Sparkles aria-hidden="true" /> Write a draft
        </SubmitButton>
        <p className="text-xs text-muted-foreground">Uses only your profile and the professor&apos;s cited sources. Nothing is sent: you send it from your own email.</p>
      </div>
      <Modal open={Boolean(confirm)} onOpenChange={(o) => !o && setConfirm(null)} title="They ask not to be emailed" description={confirm ?? undefined}>
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={pending}
            onClick={() => {
              setConfirm(null);
              form.setValue("confirmDoNotEmail", true);
              void onSubmit();
            }}
          >
            Draft anyway
          </Button>
          <Button variant="outline" onClick={() => setConfirm(null)}>
            Cancel
          </Button>
        </div>
      </Modal>
    </form>
  );
}

export function DraftEditor({
  professorId,
  emails,
  draft,
}: {
  professorId: string;
  emails: string[];
  draft: { id: string; to: string; subject: string; body: string; attachments: string[]; citations: { label: string; url: string }[]; sentAt: string | null; language: string };
}) {
  const router = useRouter();
  const [subject, setSubject] = useState(draft.subject);
  const [body, setBody] = useState(draft.body);
  const [lang, setLang] = useState(draft.language);
  const [pending, start] = useTransition();
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const sent = Boolean(draft.sentAt);
  const words = wordCount(body);
  const hints = spamHints(`${subject}\n${body}`);
  const mailto = mailtoLink(draft.to, subject, body);
  const dirty = subject !== draft.subject || body !== draft.body;

  const act = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      setNote(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error ?? "Something went wrong." });
      if (r.ok) {
        after?.();
        router.refresh();
      }
    });

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_18rem]">
      <div className="grid gap-4">
        {note ? (
          <p role="status" className={note.ok ? "text-sm" : "text-sm text-destructive"}>
            {note.text}
          </p>
        ) : null}
        <p className="text-sm text-muted-foreground">
          To: <span className="font-medium text-foreground">{draft.to}</span>
          {sent ? ` · sent ${new Date(draft.sentAt!).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}` : ""}
        </p>
        <Field id="subject" label="Subject">
          <Input id="subject" value={subject} readOnly={sent} onChange={(e) => setSubject(e.target.value)} />
        </Field>
        <Field id="body" label="Email" description={`${words} words${hints.length ? ` · may look like spam: ${hints.join(", ")}` : ""}`}>
          <Textarea id="body" rows={16} value={body} readOnly={sent} onChange={(e) => setBody(e.target.value)} aria-describedby="body-description" />
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          {!sent ? (
            <Button disabled={pending || !dirty} onClick={() => act(() => updateDraftAction(draft.id, { subject, body }))}>
              Save draft
            </Button>
          ) : null}
          <Button
            variant="outline"
            onClick={async () => {
              await navigator.clipboard.writeText(`${subject}\n\n${body}`);
              setNote({ ok: true, text: "Subject and text copied." });
            }}
          >
            <Copy aria-hidden="true" /> Copy
          </Button>
          {mailto ? (
            <a href={mailto} className={buttonVariants({ variant: "outline" })}>
              <Mail aria-hidden="true" /> Open in my email app
            </a>
          ) : (
            <span className="text-xs text-muted-foreground">Too long to open in an email app: copy it instead.</span>
          )}
          {!sent ? <MarkSentDialog professorId={professorId} emails={emails} draft={{ id: draft.id, to: draft.to, subject, body, attachments: draft.attachments }} /> : null}
        </div>
      </div>
      <aside className="grid content-start gap-4 text-sm">
        {!sent ? (
          <section className="grid gap-2 rounded-xl border p-3">
            <h2 className="font-medium">Rewrite</h2>
            <div className="flex flex-wrap gap-2">
              {(["regenerate", "shorter", "formal"] as const).map((k) => (
                <Button
                  key={k}
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  onClick={() =>
                    act(async () => {
                      const r = await rewriteDraftAction(draft.id, { kind: k, language: "" });
                      if (r.ok && r.data) {
                        setSubject(r.data.subject);
                        setBody(r.data.body);
                      }
                      return r.ok ? { ok: true, message: r.message } : { ok: false, error: r.error };
                    })
                  }
                >
                  {k === "regenerate" ? "Reword" : k === "shorter" ? "Shorter" : "More formal"}
                </Button>
              ))}
            </div>
            <div className="flex gap-2">
              <label htmlFor="translate-lang" className="sr-only">
                Translate into
              </label>
              <Input id="translate-lang" value={lang} onChange={(e) => setLang(e.target.value)} className="h-8" />
              <Button
                size="sm"
                variant="outline"
                disabled={pending || !lang.trim()}
                onClick={() =>
                  act(async () => {
                    const r = await rewriteDraftAction(draft.id, { kind: "translate", language: lang });
                    if (r.ok && r.data) {
                      setSubject(r.data.subject);
                      setBody(r.data.body);
                    }
                    return r.ok ? { ok: true, message: r.message } : { ok: false, error: r.error };
                  })
                }
              >
                Translate
              </Button>
            </div>
            {dirty ? <p className="text-xs text-muted-foreground">Rewrites use the last saved version. Save your edits first.</p> : null}
          </section>
        ) : null}
        <section className="grid gap-2 rounded-xl border p-3">
          <h2 className="font-medium">Sources used</h2>
          {draft.citations.length ? (
            <ul className="grid gap-1">
              {draft.citations.map((c) => (
                <li key={c.url}>
                  <a href={c.url} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-4">
                    {c.label}
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">No specific work is cited.</p>
          )}
          <p className="text-xs text-muted-foreground">Check every claim against these before you send.</p>
        </section>
        {!sent ? (
          <Button
            variant="ghost"
            className="w-fit text-destructive"
            disabled={pending}
            onClick={() => {
              if (window.confirm("Delete this draft?")) act(() => deleteDraftAction(draft.id), () => router.push(`/dashboard/professors/${professorId}/email`));
            }}
          >
            <Trash2 aria-hidden="true" /> Delete draft
          </Button>
        ) : null}
      </aside>
    </div>
  );
}
