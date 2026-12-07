"use client";

import { Download, RefreshCw, ScanText, Star, Trash2, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { Field } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { DOC_ACCEPT, DOC_CATEGORIES, DOC_CATEGORY_LABELS, type DocCategory } from "@/lib/documents/constants";
import { documentMetaSchema } from "@/lib/documents/schemas";
import { formatCredits } from "@/lib/credits/constants";
import type { ActionResult } from "@/lib/forms/result";
import { useActionForm } from "@/lib/forms/use-action-form";
import { deleteDocumentAction, restoreTextAction, retryDocumentAction, saveDocumentTextAction, setDefaultCvAction, updateDocumentAction } from "@/app/dashboard/documents/actions";

function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  return {
    pending,
    note,
    setNote,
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

export function DocumentActions({
  id,
  name,
  status,
  isDefaultCv,
  ocrCost,
  usage,
}: {
  id: string;
  name: string;
  status: string;
  isDefaultCv: boolean;
  ocrCost: number | null;
  usage: number;
}) {
  const router = useRouter();
  const { pending, note, setNote, run } = useRun();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const busy = status === "extracting" || status === "ocr" || status === "queued";
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-2">
        <a href={`/api/documents/${id}/file?download=1`} className="inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-sm hover:bg-muted">
          <Download className="size-4" aria-hidden="true" /> Download
        </a>
        <Button variant="outline" disabled={pending} onClick={() => fileRef.current?.click()}>
          <Upload aria-hidden="true" /> Replace file
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept={DOC_ACCEPT}
          className="sr-only"
          aria-label={`Replace ${name}`}
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            const form = new FormData();
            form.set("file", f);
            setNote({ ok: true, text: "Uploading…" });
            const res = await fetch(`/api/documents/${id}/file`, { method: "POST", body: form });
            const body = (await res.json().catch(() => ({}))) as { error?: string };
            setNote(res.ok ? { ok: true, text: "New version uploaded. The old one is kept." } : { ok: false, text: body.error ?? "The upload failed." });
            router.refresh();
          }}
        />
        {status === "failed" ? (
          <Button variant="outline" disabled={pending} onClick={() => run(() => retryDocumentAction(id, false))}>
            <RefreshCw aria-hidden="true" /> Retry
          </Button>
        ) : null}
        <Button
          variant="outline"
          disabled={pending || busy}
          onClick={() => {
            const cost = ocrCost ? ` It costs ${formatCredits(ocrCost)} credit${ocrCost === 1 ? "" : "s"}.` : "";
            if (window.confirm(`Run OCR on this document? The new text replaces the current text, which is kept as a version.${cost}`)) run(() => retryDocumentAction(id, true));
          }}
        >
          <ScanText aria-hidden="true" /> Force OCR{ocrCost ? ` (${formatCredits(ocrCost)})` : ""}
        </Button>
        <Button variant="outline" disabled={pending} onClick={() => run(() => setDefaultCvAction(isDefaultCv ? null : id))}>
          <Star aria-hidden="true" className={isDefaultCv ? "fill-current" : ""} /> {isDefaultCv ? "Unset default CV" : "Set as default CV"}
        </Button>
        <Button
          variant="ghost"
          className="text-destructive"
          disabled={pending}
          onClick={() => {
            const warn = usage ? ` It is mentioned in ${usage} email draft${usage === 1 ? "" : "s"}.` : "";
            if (window.confirm(`Delete "${name}" and every version of it?${warn} This can't be undone.`)) run(() => deleteDocumentAction(id), () => router.push("/dashboard/documents"));
          }}
        >
          <Trash2 aria-hidden="true" /> Delete
        </Button>
      </div>
      {note ? (
        <p role="status" className={note.ok ? "text-sm" : "text-sm text-destructive"}>
          {note.text}
        </p>
      ) : null}
    </div>
  );
}

export function DocumentMetaForm({ id, defaults, labels }: { id: string; defaults: { name: string; category: DocCategory; customLabel: string; notes: string }; labels: string[] }) {
  const { form, onSubmit, serverError, message, pending } = useActionForm({ schema: documentMetaSchema, action: (v) => updateDocumentAction(id, v), defaultValues: defaults });
  const e = form.formState.errors;
  const category = form.watch("category");
  return (
    <form onSubmit={onSubmit} className="grid gap-3" noValidate>
      <FormAlert error={serverError} message={message} />
      <Field id="doc-name" label="Name" error={e.name?.message}>
        <Input id="doc-name" {...form.register("name")} />
      </Field>
      <Field id="doc-cat" label="Category">
        <NativeSelect id="doc-cat" {...form.register("category")}>
          {DOC_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {DOC_CATEGORY_LABELS[c]}
            </option>
          ))}
        </NativeSelect>
      </Field>
      {category === "other" ? (
        <Field id="doc-label" label="Label">
          <Input id="doc-label" list="doc-labels" {...form.register("customLabel")} />
          <datalist id="doc-labels">
            {labels.map((l) => (
              <option key={l} value={l} />
            ))}
          </datalist>
        </Field>
      ) : null}
      <Field id="doc-notes" label="Notes">
        <Textarea id="doc-notes" rows={3} {...form.register("notes")} />
      </Field>
      <div>
        <SubmitButton pending={pending} variant="outline">
          Save details
        </SubmitButton>
      </div>
    </form>
  );
}

export function DocumentTextEditor({ id, text, versions }: { id: string; text: string; versions: { version: number; source: string; createdAt: string; chars: number }[] }) {
  const [value, setValue] = useState(text);
  const { pending, note, run } = useRun();
  return (
    <div className="grid gap-2">
      <label htmlFor="doc-text" className="sr-only">
        Extracted text
      </label>
      <Textarea id="doc-text" rows={18} className="font-mono text-xs" value={value} onChange={(e) => setValue(e.target.value)} />
      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={pending || value === text} onClick={() => run(() => saveDocumentTextAction(id, { text: value }))}>
          Save text
        </Button>
        {value !== text ? (
          <Button variant="ghost" onClick={() => setValue(text)}>
            Discard changes
          </Button>
        ) : null}
      </div>
      {note ? (
        <p role="status" className={note.ok ? "text-sm" : "text-sm text-destructive"}>
          {note.text}
        </p>
      ) : null}
      {versions.length > 1 ? (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground">Text versions ({versions.length})</summary>
          <ul className="mt-2 grid gap-1">
            {versions.map((v) => (
              <li key={v.version} className="flex items-center justify-between gap-2">
                <span>
                  v{v.version} · {v.source} · {v.chars.toLocaleString()} characters · {new Date(v.createdAt).toLocaleString()}
                </span>
                <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => restoreTextAction(id, v.version))}>
                  Restore
                </Button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
