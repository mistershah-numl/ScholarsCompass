"use client";

import { Download, Trash2, Wand2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Field } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import { SubmitButton } from "@/components/forms/submit-button";
import { Markdown } from "@/components/markdown";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { STATEMENT_TYPES, STATEMENT_TYPE_LABELS, countWords } from "@/lib/cv/constants";
import { statementCreateSchema } from "@/lib/cv/schemas";
import type { ActionResult } from "@/lib/forms/result";
import { useActionForm } from "@/lib/forms/use-action-form";
import { createStatementAction, deleteStatementAction, outlineAction, saveStatementTextAction, updateStatementAction, writeStatementAction } from "@/app/dashboard/cvs/actions";

export function NewStatementForm({ targets, defaultTarget }: { targets: { value: string; label: string }[]; defaultTarget?: string }) {
  const router = useRouter();
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: statementCreateSchema,
    action: createStatementAction,
    defaultValues: { type: "sop", title: "", target: defaultTarget ?? "", wordLimit: undefined, prompts: "" },
    onSuccess: ({ data }) => router.push(`/dashboard/cvs/statements/${data.id}`),
  });
  const e = form.formState.errors;
  return (
    <form onSubmit={onSubmit} className="grid gap-4" noValidate>
      <FormAlert error={serverError} message={message} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="s-type" label="Type">
          <NativeSelect id="s-type" {...form.register("type")}>
            {STATEMENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {STATEMENT_TYPE_LABELS[t]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="s-title" label="Title" error={e.title?.message}>
          <Input id="s-title" {...form.register("title")} placeholder="e.g. SOP – UQAC MASc" />
        </Field>
        <Field id="s-target" label="For">
          <NativeSelect id="s-target" {...form.register("target")}>
            <option value="">General</option>
            {targets.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="s-limit" label="Word limit (optional)" error={e.wordLimit?.message}>
          <Input id="s-limit" type="number" min={50} {...form.register("wordLimit")} />
        </Field>
      </div>
      <Field id="s-prompts" label="Prompts from the official page (optional)" description="Paste the questions exactly as the program asks them.">
        <Textarea id="s-prompts" rows={4} {...form.register("prompts")} />
      </Field>
      <div>
        <SubmitButton pending={pending}>Create</SubmitButton>
      </div>
    </form>
  );
}

function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  return {
    pending,
    note,
    run: <T,>(fn: () => Promise<ActionResult<T>>, after?: (d: T) => void) =>
      start(async () => {
        const r = await fn();
        setNote(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error });
        if (r.ok) {
          after?.(r.data);
          router.refresh();
        }
      }),
  };
}

/** Outline first, then the text (SPEC §L.6). Each save or generation is a new version. */
export function StatementEditor({
  id,
  outline: initialOutline,
  latest,
  wordLimit,
  projects,
  aiAllowed,
}: {
  id: string;
  outline: string;
  latest: { number: number; markdown: string } | null;
  wordLimit: number | null;
  projects: { id: string; title: string }[];
  aiAllowed: boolean;
}) {
  const router = useRouter();
  const [outline, setOutline] = useState(initialOutline);
  const [text, setText] = useState(latest?.markdown ?? "");
  const [picked, setPicked] = useState<string[]>([]);
  const [useCv, setUseCv] = useState(true);
  const [notes, setNotes] = useState("");
  const [preview, setPreview] = useState(false);
  const [unsupported, setUnsupported] = useState<string[]>([]);
  const { pending, note, run } = useRun();
  const words = countWords(text);
  const over = wordLimit !== null && words > wordLimit;
  return (
    <div className="grid gap-6 lg:grid-cols-[22rem_1fr]">
      <div className="grid content-start gap-4 text-sm">
        <fieldset className="grid gap-1">
          <legend className="mb-1 font-medium">Facts to use</legend>
          <label className="flex items-center gap-2">
            <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={useCv} onChange={(e) => setUseCv(e.target.checked)} /> My default CV
          </label>
          {projects.map((p) => (
            <label key={p.id} className="flex items-center gap-2">
              <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={picked.includes(p.id)} onChange={(e) => setPicked((x) => (e.target.checked ? [...x, p.id] : x.filter((y) => y !== p.id)))} />
              {p.title}
            </label>
          ))}
          <p className="text-xs text-muted-foreground">Your profile is always used.</p>
        </fieldset>
        <Field id="s-notes" label="Notes for the outline (optional)">
          <Textarea id="s-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What you want to say, in your own words." />
        </Field>
        {aiAllowed ? (
          <Button variant="outline" disabled={pending} onClick={() => run(() => outlineAction(id, { projectIds: picked, useCv, notes }), (d) => setOutline(d.outline))}>
            <Wand2 aria-hidden="true" /> {outline ? "New outline" : "Draft an outline"}
          </Button>
        ) : null}
        <Field id="s-outline" label="Outline (edit, then write)">
          <Textarea id="s-outline" rows={10} value={outline} onChange={(e) => setOutline(e.target.value)} />
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={pending} onClick={() => run(() => updateStatementAction(id, { outline }))}>
            Save outline
          </Button>
          {aiAllowed ? (
            <Button
              disabled={pending || !outline.trim()}
              onClick={() =>
                run(
                  async () => {
                    await updateStatementAction(id, { outline });
                    return writeStatementAction(id, { projectIds: picked, useCv });
                  },
                  (d) => setUnsupported(d.unsupported),
                )
              }
            >
              Write from outline
            </Button>
          ) : null}
        </div>
      </div>
      <div className="grid content-start gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className={over ? "font-medium text-destructive" : "text-muted-foreground"} role="status">
            {words} word{words === 1 ? "" : "s"}
            {wordLimit ? ` of ${wordLimit}${over ? " (over the limit)" : ""}` : ""}
          </span>
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={() => setPreview((p) => !p)}>
              {preview ? "Edit" : "Preview"}
            </Button>
            {latest ? (
              <a href={`/api/statements/${id}/pdf`} className="inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-sm hover:bg-muted">
                <Download className="size-4" aria-hidden="true" /> PDF
              </a>
            ) : null}
          </div>
        </div>
        {unsupported.length ? (
          <p role="alert" className="text-sm text-amber-700 dark:text-amber-400">
            Not found in your sources, check before using: {unsupported.join(", ")}
          </p>
        ) : null}
        {preview ? (
          <div className="min-h-64 rounded-md border p-4">
            <Markdown>{text || "_Nothing yet._"}</Markdown>
          </div>
        ) : (
          <>
            <label htmlFor="s-text" className="sr-only">
              Text
            </label>
            <Textarea id="s-text" rows={24} value={text} onChange={(e) => setText(e.target.value)} />
          </>
        )}
        <div className="flex flex-wrap gap-2">
          <Button disabled={pending || !text.trim() || text === latest?.markdown} onClick={() => run(() => saveStatementTextAction(id, text))}>
            Save as new version
          </Button>
          <Button
            variant="ghost"
            className="text-destructive"
            disabled={pending}
            onClick={async () => {
              if (!window.confirm("Delete this statement and all its versions?")) return;
              await deleteStatementAction(id);
              router.push("/dashboard/cvs?type=statement");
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
    </div>
  );
}
