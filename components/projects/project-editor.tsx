"use client";

import { Plus, Sparkles, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Controller, useFieldArray } from "react-hook-form";
import { Field } from "@/components/forms/field";
import { FormAlert } from "@/components/forms/form-alert";
import { SubmitButton } from "@/components/forms/submit-button";
import { TagInput } from "@/components/forms/tag-input";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useActionForm } from "@/lib/forms/use-action-form";
import { projectSchema, type ProjectFormInput } from "@/lib/projects/schemas";
import { createProjectAction, deleteProjectAction, projectAssistAction, updateProjectAction } from "@/app/dashboard/projects/actions";

type Suggestion = { kind: "bullets" | "summary" | "tags"; bullets: string[]; summary: string; tags: string[] };

/**
 * Project form (left) and AI help (right) (SPEC §K.1). Suggestions change the form
 * only when the user accepts them; saving is a separate step.
 */
export function ProjectEditor({ id, defaults, aiAllowed }: { id: string | null; defaults: ProjectFormInput; aiAllowed: boolean }) {
  const router = useRouter();
  const { form, onSubmit, serverError, message, pending } = useActionForm({
    schema: projectSchema,
    action: (v) => (id ? updateProjectAction(id, v) : createProjectAction(v)),
    defaultValues: defaults,
    onSuccess: ({ data }) => {
      if (!id) router.push(`/dashboard/projects/${data.id}`);
      else router.refresh();
    },
  });
  const links = useFieldArray({ control: form.control, name: "links" });
  const e = form.formState.errors;
  const ongoing = form.watch("ongoing");
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [asking, startAsk] = useTransition();

  const ask = (kind: Suggestion["kind"]) =>
    startAsk(async () => {
      setAiError(null);
      if (!id) return setAiError("Save the project first.");
      const r = await projectAssistAction(id, kind, form.getValues());
      if (!r.ok) return setAiError(r.error);
      setSuggestion({ kind, ...r.data });
    });

  const editor = (
    <form onSubmit={onSubmit} className="grid gap-4" noValidate>
      <FormAlert error={serverError} message={message} />
      <Field id="p-title" label="Title" error={e.title?.message}>
        <Input id="p-title" {...form.register("title")} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="p-role" label="Your role">
          <Input id="p-role" {...form.register("role")} placeholder="e.g. Lead developer" />
        </Field>
        <Field id="p-org" label="Organisation or course">
          <Input id="p-org" {...form.register("organisation")} />
        </Field>
        <Field id="p-start" label="Start (YYYY-MM)" error={e.startDate?.message}>
          <Input id="p-start" {...form.register("startDate")} placeholder="2025-01" />
        </Field>
        <Field id="p-end" label="End (YYYY-MM)" error={e.endDate?.message}>
          <Input id="p-end" disabled={ongoing} {...form.register("endDate")} placeholder="2025-06" />
        </Field>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="size-4 accent-[var(--primary)]" {...form.register("ongoing")} /> Ongoing
      </label>
      <Field id="p-summary" label="One-line summary" error={e.summary?.message}>
        <Input id="p-summary" {...form.register("summary")} />
      </Field>
      <Field id="p-details" label="Details (Markdown: problem, approach, results)">
        <Textarea id="p-details" rows={8} {...form.register("details")} />
      </Field>
      <Field id="p-tech" label="Tech">
        <Controller control={form.control} name="techTags" render={({ field }) => <TagInput id="p-tech" value={field.value ?? []} onChange={field.onChange} max={30} placeholder="e.g. PyTorch" />} />
      </Field>
      <Field id="p-topics" label="Topics">
        <Controller control={form.control} name="topicTags" render={({ field }) => <TagInput id="p-topics" value={field.value ?? []} onChange={field.onChange} max={20} placeholder="e.g. intrusion detection" />} />
      </Field>
      <Field id="p-metrics" label="Outcome metrics" description="Only real results, e.g. “F1 0.94” or “latency −30%”.">
        <Controller control={form.control} name="metrics" render={({ field }) => <TagInput id="p-metrics" value={field.value ?? []} onChange={field.onChange} max={10} />} />
      </Field>
      <Field id="p-bullets" label="CV bullets (one per line)">
        <Controller
          control={form.control}
          name="bullets"
          render={({ field }) => (
            <Textarea
              id="p-bullets"
              rows={4}
              value={(field.value ?? []).join("\n")}
              onChange={(ev) =>
                field.onChange(
                  ev.target.value
                    .split("\n")
                    .map((l) => l.replace(/^[-•]\s*/, ""))
                    .filter((l, i, arr) => l.trim() || i < arr.length - 1),
                )
              }
            />
          )}
        />
      </Field>
      <fieldset className="grid gap-2">
        <legend className="text-sm font-medium">Links</legend>
        {links.fields.map((f, i) => (
          <div key={f.id} className="flex gap-2">
            <Input aria-label="Label" placeholder="Repo" {...form.register(`links.${i}.label`)} className="w-32" />
            <Input aria-label="URL" placeholder="https://…" {...form.register(`links.${i}.url`)} />
            <Button type="button" size="icon-sm" variant="ghost" aria-label="Remove link" onClick={() => links.remove(i)}>
              <X aria-hidden="true" />
            </Button>
          </div>
        ))}
        {e.links ? <p className="text-xs text-destructive">Check the links (https only).</p> : null}
        <div>
          <Button type="button" size="sm" variant="outline" onClick={() => links.append({ label: "", url: "" })} disabled={links.fields.length >= 10}>
            <Plus aria-hidden="true" /> Add link
          </Button>
        </div>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="p-pubs" label="Related publications">
          <Controller control={form.control} name="publications" render={({ field }) => <TagInput id="p-pubs" value={field.value ?? []} onChange={field.onChange} max={10} />} />
        </Field>
        <Field id="p-team" label="Team size">
          <Input id="p-team" type="number" min={1} {...form.register("teamSize")} />
        </Field>
      </div>
      <div className="flex flex-wrap gap-2">
        <SubmitButton pending={pending}>{id ? "Save project" : "Add project"}</SubmitButton>
        {id ? (
          <Button
            type="button"
            variant="ghost"
            className="text-destructive"
            onClick={async () => {
              if (!window.confirm("Delete this project? Its links are removed too.")) return;
              await deleteProjectAction(id);
              router.push("/dashboard/projects");
            }}
          >
            <Trash2 aria-hidden="true" /> Delete
          </Button>
        ) : null}
      </div>
    </form>
  );

  if (!id) return editor;
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div>{editor}</div>
      <div className="grid content-start gap-3 rounded-xl border p-4">
        <h2 className="font-medium">AI help</h2>
        <p className="text-sm text-muted-foreground">Suggestions use only what this project says. Nothing changes until you accept it, then save.</p>
        {aiAllowed ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={asking} onClick={() => ask("bullets")}>
              <Sparkles aria-hidden="true" /> Turn my notes into CV bullets
            </Button>
            <Button variant="outline" disabled={asking} onClick={() => ask("summary")}>
              Write a 2-line summary
            </Button>
            <Button variant="outline" disabled={asking} onClick={() => ask("tags")}>
              Suggest topic tags
            </Button>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">AI help is turned off on this site.</p>
        )}
        {asking ? <p className="text-sm text-muted-foreground">Thinking…</p> : null}
        {aiError ? (
          <p role="alert" className="text-sm text-destructive">
            {aiError}
          </p>
        ) : null}
        {suggestion ? (
          <div className="grid gap-2 rounded-lg bg-muted/50 p-3 text-sm">
            {suggestion.kind === "bullets" ? (
              <ul className="list-disc pl-5">
                {suggestion.bullets.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            ) : suggestion.kind === "summary" ? (
              <p>{suggestion.summary}</p>
            ) : (
              <p>{suggestion.tags.join(", ")}</p>
            )}
            <div className="flex gap-2">
              <Button
                size="sm"
                onClick={() => {
                  if (suggestion.kind === "bullets") form.setValue("bullets", suggestion.bullets, { shouldDirty: true });
                  else if (suggestion.kind === "summary") form.setValue("summary", suggestion.summary.slice(0, 400), { shouldDirty: true });
                  else form.setValue("topicTags", [...new Set([...(form.getValues("topicTags") ?? []), ...suggestion.tags])].slice(0, 20), { shouldDirty: true });
                  setSuggestion(null);
                }}
              >
                Accept
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setSuggestion(null)}>
                Dismiss
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
