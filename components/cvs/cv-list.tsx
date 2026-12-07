"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { COMPILE_STATUS_LABELS, type CompileStatus } from "@/lib/cv/constants";
import { bulkDeleteVersionsAction } from "@/app/dashboard/cvs/actions";

export type CvRow = { id: string; cvId: string; cvName: string; number: number; name: string; compileStatus: CompileStatus; hasPdf: boolean; pages: number | null; target: string | null; created: string };

/** CV versions with bulk ZIP download and delete (SPEC §L.7). */
export function CvVersionList({ rows }: { rows: CvRow[] }) {
  const router = useRouter();
  const [selected, setSelected] = useState<string[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const zipForm = useRef<HTMLFormElement | null>(null);
  const all = selected.length === rows.length && rows.length > 0;
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={all} onChange={(e) => setSelected(e.target.checked ? rows.map((r) => r.id) : [])} aria-label="Select all versions" />
          {selected.length ? `${selected.length} selected` : "Select"}
        </label>
        <Button size="sm" variant="outline" disabled={!selected.length} onClick={() => zipForm.current?.submit()}>
          Download PDFs (ZIP)
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="text-destructive"
          disabled={!selected.length || pending}
          onClick={() => {
            if (!window.confirm(`Delete ${selected.length} version${selected.length === 1 ? "" : "s"}? This can't be undone.`)) return;
            start(async () => {
              const r = await bulkDeleteVersionsAction(selected);
              setNote(r.ok ? (r.message ?? null) : r.error);
              setSelected([]);
              router.refresh();
            });
          }}
        >
          Delete
        </Button>
        {note ? <span role="status">{note}</span> : null}
      </div>
      <form ref={zipForm} method="post" action="/api/cvs/zip" className="hidden">
        {selected.map((id) => (
          <input key={id} type="hidden" name="v" value={id} />
        ))}
      </form>
      <ul className="grid gap-2">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-3 rounded-xl border p-3 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-[var(--primary)]"
              aria-label={`Select ${r.cvName} v${r.number}`}
              checked={selected.includes(r.id)}
              onChange={(e) => setSelected((x) => (e.target.checked ? [...x, r.id] : x.filter((y) => y !== r.id)))}
            />
            <div className="min-w-0 flex-1">
              <Link href={`/dashboard/cvs/${r.cvId}?v=${r.number}`} className="font-medium underline-offset-4 hover:underline">
                {r.cvName} · v{r.number}
              </Link>{" "}
              <span className="text-muted-foreground">{r.name}</span>
              <p className="text-xs text-muted-foreground">
                {r.target ? `${r.target} · ` : ""}
                {r.created}
                {r.pages ? ` · ${r.pages} page${r.pages === 1 ? "" : "s"}` : ""}
              </p>
            </div>
            <Badge variant={r.compileStatus === "ok" ? "secondary" : r.compileStatus === "failed" ? "destructive" : "outline"}>{COMPILE_STATUS_LABELS[r.compileStatus]}</Badge>
          </li>
        ))}
      </ul>
    </div>
  );
}
