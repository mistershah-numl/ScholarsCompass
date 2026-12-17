"use client";

import { Copy, Download, FileCode2, Hammer, Pencil, Scissors, Star, Trash2, Upload, Wand2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Field } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { CV_TEMPLATES, CV_TEMPLATE_LABELS, EMPHASES, type CvTemplate } from "@/lib/cv/constants";
import { formatMb } from "@/lib/uploads/platform";
import type { ActionResult } from "@/lib/forms/result";
import {
  compileAction,
  createFromTemplateAction,
  deleteVersionAction,
  discardDraftAction,
  duplicateVersionAction,
  renameVersionAction,
  repairAction,
  saveDraftAction,
  saveVersionAction,
  setDefaultFromVersionAction,
  shortenAction,
  tailorAction,
} from "@/app/dashboard/cvs/actions";

function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  return {
    pending,
    note,
    setNote,
    run: <T,>(fn: () => Promise<ActionResult<T>>, after?: (data: T) => void) =>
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

function Note({ note }: { note: { ok: boolean; text: string } | null }) {
  return note ? (
    <p role="status" className={note.ok ? "text-sm" : "text-sm text-destructive"}>
      {note.text}
    </p>
  ) : null;
}

export function TemplatePicker({ hasBase }: { hasBase: boolean }) {
  const router = useRouter();
  const { pending, note, run } = useRun();
  const [asBase, setAsBase] = useState(!hasBase);
  return (
    <div className="grid gap-3">
      <div className="grid gap-3 sm:grid-cols-3">
        {CV_TEMPLATES.map((t: CvTemplate) => (
          <button
            key={t}
            type="button"
            disabled={pending}
            className="grid gap-1 rounded-xl border p-4 text-left hover:border-primary disabled:opacity-60"
            onClick={() => run(() => createFromTemplateAction({ template: t, asBase }), (d) => router.push(`/dashboard/cvs/${d.cvId}?v=${d.number}`))}
          >
            <span className="font-medium">{CV_TEMPLATE_LABELS[t]}</span>
            <span className="text-xs text-muted-foreground">{t === "academic" ? "Centred header, serif, generous spacing." : t === "modern" ? "Sans-serif with an accent colour." : "Dense layout for two pages."}</span>
          </button>
        ))}
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={asBase} onChange={(e) => setAsBase(e.target.checked)} />
        Make it my base CV{hasBase ? " (adds a version to the existing base CV)" : ""}
      </label>
      <Note note={note} />
    </div>
  );
}

export function ImportLatexForm({ hasBase, maxBytes }: { hasBase: boolean; maxBytes: number }) {
  const router = useRouter();
  const ref = useRef<HTMLInputElement | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [mains, setMains] = useState<string[] | null>(null);
  const [main, setMain] = useState("");
  const [engine, setEngine] = useState("");
  const [asBase, setAsBase] = useState(!hasBase);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function send() {
    if (!file) return setError("Choose a .tex or .zip file.");
    if (file.size > maxBytes) return setError(`The file is larger than ${formatMb(maxBytes)}.`);
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.set("file", file);
    if (main) form.set("main", main);
    if (engine) form.set("engine", engine);
    if (asBase) form.set("asBase", "1");
    const res = await fetch("/api/cvs/import", { method: "POST", body: form });
    const body = (await res.json().catch(() => ({}))) as { error?: string; needsMain?: string[]; cvId?: string; number?: number };
    setBusy(false);
    if (res.status === 409 && body.needsMain) {
      setMains(body.needsMain);
      setMain(body.needsMain[0] ?? "");
      return setError("Choose the main file.");
    }
    if (!res.ok) return setError(body.error ?? "The upload failed.");
    router.push(`/dashboard/cvs/${body.cvId}?v=${body.number}`);
  }
  return (
    <div className="grid gap-3 text-sm">
      <input
        ref={ref}
        type="file"
        accept=".tex,.zip"
        className="sr-only"
        aria-label="LaTeX file"
        onChange={(e) => {
          setFile(e.target.files?.[0] ?? null);
          setMains(null);
          setMain("");
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" onClick={() => ref.current?.click()}>
          <Upload aria-hidden="true" /> Choose .tex or .zip
        </Button>
        <span className="text-muted-foreground">{file ? file.name : `Up to ${formatMb(maxBytes)} and 100 files (.cls, .sty, .bib and images allowed).`}</span>
      </div>
      {mains ? (
        <Field id="main-file" label="Main file">
          <NativeSelect id="main-file" value={main} onChange={(e) => setMain(e.target.value)}>
            {mains.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </NativeSelect>
        </Field>
      ) : null}
      <Field id="engine" label="Engine">
        <NativeSelect id="engine" value={engine} onChange={(e) => setEngine(e.target.value)}>
          <option value="">Detect (pdfLaTeX unless fontspec is used)</option>
          <option value="pdflatex">pdfLaTeX</option>
          <option value="xelatex">XeLaTeX</option>
          <option value="lualatex">LuaLaTeX</option>
        </NativeSelect>
      </Field>
      <label className="flex items-center gap-2">
        <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={asBase} onChange={(e) => setAsBase(e.target.checked)} />
        Make it my base CV
      </label>
      <div>
        <Button onClick={send} disabled={busy || !file}>
          {busy ? "Uploading…" : "Upload and compile"}
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function VersionActions({
  version,
  canRepair,
  canShorten,
  aiAllowed,
}: {
  version: { id: string; cvId: string; number: number; name: string; hasPdf: boolean; status: string };
  canRepair: boolean;
  canShorten: boolean;
  aiAllowed: boolean;
}) {
  const router = useRouter();
  const { pending, note, setNote, run } = useRun();
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-2">
        {version.hasPdf ? (
          <a href={`/api/cvs/versions/${version.id}/pdf?download=1`} className="inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-sm hover:bg-muted">
            <Download className="size-4" aria-hidden="true" /> PDF
          </a>
        ) : null}
        <a href={`/api/cvs/versions/${version.id}/source`} className="inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-sm hover:bg-muted">
          <FileCode2 className="size-4" aria-hidden="true" /> Source
        </a>
        <Button variant="outline" disabled={pending || version.status === "compiling"} onClick={() => run(() => compileAction(version.id))}>
          <Hammer aria-hidden="true" /> Compile
        </Button>
        {canRepair && aiAllowed ? (
          <Button variant="outline" disabled={pending} onClick={() => run(() => repairAction(version.id))}>
            <Wand2 aria-hidden="true" /> Repair with AI
          </Button>
        ) : null}
        {canShorten && aiAllowed ? (
          <Button variant="outline" disabled={pending} onClick={() => run(() => shortenAction(version.id), (d) => router.push(`/dashboard/cvs/${version.cvId}?v=${d.number}`))}>
            <Scissors aria-hidden="true" /> Shorten to fit
          </Button>
        ) : null}
        <Button
          variant="outline"
          disabled={pending}
          onClick={() => {
            const name = window.prompt("Version name", version.name);
            if (name) run(() => renameVersionAction(version.id, name));
          }}
        >
          <Pencil aria-hidden="true" /> Rename
        </Button>
        <Button variant="outline" disabled={pending} onClick={() => run(() => duplicateVersionAction(version.id), (d) => router.push(`/dashboard/cvs/${version.cvId}?v=${d.number}`))}>
          <Copy aria-hidden="true" /> Duplicate
        </Button>
        {version.hasPdf ? (
          <Button variant="outline" disabled={pending} onClick={() => run(() => setDefaultFromVersionAction(version.id))}>
            <Star aria-hidden="true" /> Set as default CV
          </Button>
        ) : null}
        <Button
          variant="ghost"
          className="text-destructive"
          disabled={pending}
          onClick={async () => {
            if (!window.confirm(`Delete v${version.number}? This can't be undone.`)) return;
            const r = await deleteVersionAction(version.id, false);
            if (r.ok && r.data.sent) {
              if (!window.confirm(r.message ?? "Delete anyway?")) return;
              await deleteVersionAction(version.id, true);
            } else if (!r.ok) return setNote({ ok: false, text: r.error });
            router.push(`/dashboard/cvs/${version.cvId}`);
            router.refresh();
          }}
        >
          <Trash2 aria-hidden="true" /> Delete
        </Button>
      </div>
      <Note note={note} />
    </div>
  );
}

/**
 * LaTeX source editor. Edits are kept as a draft (one per CV, autosaved) and become
 * an immutable version only on "Save version" (SPEC §L.4).
 */
export function SourceEditor({ cvId, basedOn, files, main, hasDraft }: { cvId: string; basedOn: number; files: Record<string, string>; main: string; hasDraft: boolean }) {
  const router = useRouter();
  const names = Object.keys(files).sort((a, b) => (a === main ? -1 : b === main ? 1 : a.localeCompare(b)));
  const [current, setCurrent] = useState(main);
  const [values, setValues] = useState(files);
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState<string | null>(hasDraft ? "Unsaved edits restored from your draft." : null);
  const { pending, note, run } = useRun();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!dirty) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      const r = await saveDraftAction(cvId, basedOn, values);
      setSaved(r.ok ? "Draft saved." : r.error);
    }, 1200);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [values, dirty, cvId, basedOn]);

  return (
    <div className="grid gap-2">
      {names.length > 1 ? (
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="Files">
          {names.map((n) => (
            <button key={n} type="button" role="tab" aria-selected={current === n} className={`rounded-md px-2 py-1 font-mono text-xs ${current === n ? "bg-muted" : "hover:bg-muted/60"}`} onClick={() => setCurrent(n)}>
              {n}
            </button>
          ))}
        </div>
      ) : null}
      <label htmlFor="latex-source" className="sr-only">
        {current}
      </label>
      <Textarea
        id="latex-source"
        rows={26}
        spellCheck={false}
        className="font-mono text-xs"
        value={values[current] ?? ""}
        onChange={(e) => {
          setValues((v) => ({ ...v, [current]: e.target.value }));
          setDirty(true);
          setSaved(null);
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          disabled={pending || (!dirty && !hasDraft)}
          onClick={() => {
            const name = window.prompt("Name for the new version", "Edited") ?? "";
            run(async () => {
              await saveDraftAction(cvId, basedOn, values);
              return saveVersionAction(cvId, name);
            }, (d) => router.push(`/dashboard/cvs/${cvId}?v=${d.number}`));
          }}
        >
          Save version
        </Button>
        {dirty || hasDraft ? (
          <Button
            variant="ghost"
            disabled={pending}
            onClick={() =>
              run(
                () => discardDraftAction(cvId),
                () => {
                  setValues(files);
                  setDirty(false);
                },
              )
            }
          >
            Discard edits
          </Button>
        ) : null}
        <span className="text-xs text-muted-foreground" role="status">
          {saved}
        </span>
      </div>
      <Note note={note} />
    </div>
  );
}

export function TailorForm({
  cvId,
  baseVersionId,
  targets,
  projects,
  defaultTarget,
}: {
  cvId: string;
  baseVersionId: string;
  targets: { value: string; label: string }[];
  projects: { id: string; title: string }[];
  defaultTarget?: string;
}) {
  const router = useRouter();
  const { pending, note, run } = useRun();
  const [target, setTarget] = useState(defaultTarget ?? "");
  const [picked, setPicked] = useState<string[]>([]);
  const [instructions, setInstructions] = useState("");
  const [pageTarget, setPageTarget] = useState("1");
  const [emphasis, setEmphasis] = useState<(typeof EMPHASES)[number]>("research");
  const [name, setName] = useState("");
  return (
    <div className="grid gap-3 text-sm">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="t-target" label="Target">
          <NativeSelect id="t-target" value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">General (no specific target)</option>
            {targets.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="t-name" label="Version name">
          <Input id="t-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. UQAC MASc – IoT security" />
        </Field>
        <Field id="t-pages" label="Page target">
          <NativeSelect id="t-pages" value={pageTarget} onChange={(e) => setPageTarget(e.target.value)}>
            <option value="1">1 page</option>
            <option value="2">2 pages</option>
          </NativeSelect>
        </Field>
        <Field id="t-emphasis" label="Emphasis">
          <NativeSelect id="t-emphasis" value={emphasis} onChange={(e) => setEmphasis(e.target.value as (typeof EMPHASES)[number])}>
            {EMPHASES.map((x) => (
              <option key={x} value={x}>
                {x.charAt(0).toUpperCase() + x.slice(1)}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>
      {projects.length ? (
        <fieldset className="grid gap-1">
          <legend className="mb-1 font-medium">Highlight projects</legend>
          {projects.map((p) => (
            <label key={p.id} className="flex items-center gap-2">
              <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={picked.includes(p.id)} onChange={(e) => setPicked((x) => (e.target.checked ? [...x, p.id] : x.filter((y) => y !== p.id)))} />
              {p.title}
            </label>
          ))}
          <p className="text-xs text-muted-foreground">Projects linked to the target and starred are included automatically.</p>
        </fieldset>
      ) : null}
      <Field id="t-instr" label="Instructions (optional)">
        <Textarea id="t-instr" rows={3} value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="e.g. Focus on security research; drop the retail job." />
      </Field>
      <div>
        <Button disabled={pending} onClick={() => run(() => tailorAction(cvId, { baseVersionId, target, projectIds: picked, instructions, pageTarget, emphasis, name }), (d) => router.push(`/dashboard/cvs/${d.cvId}?v=${d.number}`))}>
          <Wand2 aria-hidden="true" /> {pending ? "Tailoring…" : "Tailor a new version"}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">The model may reorder and rewrite, but only with facts from your profile, projects and this CV. Numbers or dates it can&apos;t find in those are flagged.</p>
      <Note note={note} />
    </div>
  );
}
