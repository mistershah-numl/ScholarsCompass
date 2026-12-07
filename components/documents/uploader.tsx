"use client";

import { Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { Field } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { DOC_ACCEPT, DOC_CATEGORIES, DOC_CATEGORY_LABELS, formatBytes, type DocCategory } from "@/lib/documents/constants";

type Item = { key: string; name: string; size: number; progress: number; status: "uploading" | "done" | "error"; message?: string };

function upload(url: string, form: FormData, onProgress: (p: number) => void): Promise<{ ok: boolean; error?: string }> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      let body: { error?: string } = {};
      try {
        body = JSON.parse(xhr.responseText) as { error?: string };
      } catch {
        /* not JSON */
      }
      resolve(xhr.status >= 200 && xhr.status < 300 ? { ok: true } : { ok: false, error: body.error ?? "The upload failed." });
    };
    xhr.onerror = () => resolve({ ok: false, error: "The connection was interrupted." });
    xhr.send(form);
  });
}

/** Drag-and-drop uploader: several files at once, per-file progress (SPEC §J.1). */
export function DocumentUploader({ labels, maxFileBytes, disabledReason }: { labels: string[]; maxFileBytes: number; disabledReason: string | null }) {
  const router = useRouter();
  const inputId = useId();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [category, setCategory] = useState<DocCategory>("cv");
  const [label, setLabel] = useState("");
  const [skip, setSkip] = useState(false);
  const [items, setItems] = useState<Item[]>([]);
  const [drag, setDrag] = useState(false);

  async function send(files: FileList | File[]) {
    const list = Array.from(files);
    if (!list.length) return;
    const batch = list.map((f) => ({ key: `${f.name}-${f.size}-${Math.random()}`, name: f.name, size: f.size, progress: 0, status: "uploading" as const }));
    setItems((cur) => [...batch, ...cur]);
    await Promise.all(
      list.map(async (file, i) => {
        const key = batch[i].key;
        const set = (patch: Partial<Item>) => setItems((cur) => cur.map((it) => (it.key === key ? { ...it, ...patch } : it)));
        if (file.size > maxFileBytes) return set({ status: "error", message: `Larger than ${formatBytes(maxFileBytes)}.` });
        const form = new FormData();
        form.set("file", file);
        form.set("category", category);
        if (category === "other") form.set("customLabel", label);
        if (category === "id_document" && skip) form.set("skipExtraction", "1");
        const r = await upload("/api/documents", form, (p) => set({ progress: p }));
        set(r.ok ? { status: "done", progress: 100 } : { status: "error", message: r.error });
      }),
    );
    router.refresh();
  }

  if (disabledReason) return <p className="text-sm text-muted-foreground">{disabledReason}</p>;
  return (
    <div className="grid gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id={`${inputId}-cat`} label="Category">
          <NativeSelect id={`${inputId}-cat`} value={category} onChange={(e) => setCategory(e.target.value as DocCategory)}>
            {DOC_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {DOC_CATEGORY_LABELS[c]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        {category === "other" ? (
          <Field id={`${inputId}-label`} label="Label">
            <Input id={`${inputId}-label`} list={`${inputId}-labels`} value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Research portfolio" />
            <datalist id={`${inputId}-labels`}>
              {labels.map((l) => (
                <option key={l} value={l} />
              ))}
            </datalist>
          </Field>
        ) : null}
      </div>
      {category === "id_document" ? (
        <div className="grid gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
          <p>Only upload a passport or ID if an application really needs it.</p>
          <label className="flex items-center gap-2">
            <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={skip} onChange={(e) => setSkip(e.target.checked)} />
            Don&apos;t extract text from it
          </label>
        </div>
      ) : null}
      <div
        className={`grid place-items-center gap-2 rounded-xl border-2 border-dashed p-8 text-center text-sm ${drag ? "border-primary bg-primary/5" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          void send(e.dataTransfer.files);
        }}
      >
        <Upload className="size-6 text-muted-foreground" aria-hidden="true" />
        <p>Drop files here, or</p>
        <input
          ref={fileRef}
          id={inputId}
          type="file"
          multiple
          accept={DOC_ACCEPT}
          className="sr-only"
          onChange={(e) => {
            if (e.target.files) void send(e.target.files);
            e.target.value = "";
          }}
        />
        <Button type="button" variant="outline" onClick={() => fileRef.current?.click()}>
          Choose files
        </Button>
        <p className="text-xs text-muted-foreground">PDF, DOCX, TXT, MD, TEX, PNG, JPG or WEBP, up to {formatBytes(maxFileBytes)} each.</p>
      </div>
      {items.length ? (
        <ul className="grid gap-2" aria-label="Uploads">
          {items.map((it) => (
            <li key={it.key} className="grid gap-1 text-sm">
              <div className="flex justify-between gap-2">
                <span className="truncate">{it.name}</span>
                <span className={it.status === "error" ? "text-destructive" : "text-muted-foreground"}>{it.status === "error" ? it.message : it.status === "done" ? "Uploaded" : `${it.progress}%`}</span>
              </div>
              <progress className="h-1.5 w-full" max={100} value={it.progress} aria-label={`Upload of ${it.name}`} />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
