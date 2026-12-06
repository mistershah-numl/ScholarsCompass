"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ActionResult } from "@/lib/forms/result";
import { adminDeleteAction, adminRecheckAction, applyEditAction, mergeAction, publishAction, resolveReportAction } from "./actions";
import { adminDeleteProfAction, adminRecheckProfAction, applyProfEditAction, mergeProfAction, publishProfAction, resolveProfReportAction } from "./prof-actions";

function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const run = (fn: () => Promise<ActionResult<unknown>>) =>
    start(async () => {
      const r = await fn();
      if (!r.ok && r.code === "fresh_mfa_required") {
        router.push(`/two-factor/verify?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
        return;
      }
      setNote(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error });
      if (r.ok) router.refresh();
    });
  return { pending, note, run };
}

function Note({ note }: { note: { ok: boolean; text: string } | null }) {
  return note ? (
    <span role="status" className={note.ok ? "text-xs" : "text-xs text-destructive"}>
      {note.text}
    </span>
  ) : null;
}

type Entity = "opportunities" | "professors";
const ACTIONS = {
  opportunities: { apply: applyEditAction, publish: publishAction, resolve: resolveReportAction, recheck: adminRecheckAction, del: adminDeleteAction, merge: mergeAction },
  professors: { apply: applyProfEditAction, publish: publishProfAction, resolve: resolveProfReportAction, recheck: adminRecheckProfAction, del: adminDeleteProfAction, merge: mergeProfAction },
} as const;

export function ReportActions({ reportId, kind, opportunityId, entity = "opportunities" }: { reportId: string; kind: string; opportunityId: string; entity?: Entity }) {
  const { pending, note, run } = useRun();
  const { apply: applyEditAction, publish: publishAction, resolve: resolveReportAction } = ACTIONS[entity];
  return (
    <span className="flex flex-wrap items-center gap-1">
      {kind === "edit" ? (
        <Button size="sm" disabled={pending} onClick={() => run(() => applyEditAction(reportId))}>
          Apply edit
        </Button>
      ) : null}
      {kind === "catalog" ? (
        <Button size="sm" disabled={pending} onClick={() => run(() => publishAction(opportunityId, reportId))}>
          Publish
        </Button>
      ) : null}
      <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => resolveReportAction(reportId, "resolved"))}>
        Resolved
      </Button>
      <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => resolveReportAction(reportId, "dismissed"))}>
        Dismiss
      </Button>
      <Note note={note} />
    </span>
  );
}

export function RecordActions({ id, title, saves, isPrivate, entity = "opportunities" }: { id: string; title: string; saves: number; isPrivate: boolean; entity?: Entity }) {
  const { pending, note, run } = useRun();
  const { recheck: adminRecheckAction, publish: publishAction, del: adminDeleteAction } = ACTIONS[entity];
  return (
    <span className="flex flex-wrap items-center justify-end gap-1">
      <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => adminRecheckAction(id))}>
        Re-check
      </Button>
      {isPrivate ? (
        <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => publishAction(id))}>
          Publish
        </Button>
      ) : null}
      <Button
        size="sm"
        variant="ghost"
        className="text-destructive"
        disabled={pending}
        onClick={() => {
          if (window.confirm(`Delete "${title}"? ${saves} user save(s) and their notes will be removed too.`)) run(() => adminDeleteAction(id));
        }}
      >
        Delete
      </Button>
      <Note note={note} />
    </span>
  );
}

export function MergeForm({ keep: initialKeep = "", remove: initialRemove = "", entity = "opportunities" }: { keep?: string; remove?: string; entity?: Entity }) {
  const { pending, note, run } = useRun();
  const mergeAction = ACTIONS[entity].merge;
  const [keep, setKeep] = useState(initialKeep);
  const [remove, setRemove] = useState(initialRemove);
  return (
    <form
      className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        if (window.confirm("Merge these records? Saves, reports and history move to the record you keep.")) run(() => mergeAction(keep.trim(), remove.trim()));
      }}
    >
      <div className="grid gap-1">
        <label htmlFor="keep" className="text-xs font-medium">
          Keep (record ID)
        </label>
        <Input id="keep" value={keep} onChange={(e) => setKeep(e.target.value)} />
      </div>
      <div className="grid gap-1">
        <label htmlFor="remove" className="text-xs font-medium">
          Merge into it and retire (record ID)
        </label>
        <Input id="remove" value={remove} onChange={(e) => setRemove(e.target.value)} />
      </div>
      <Button type="submit" disabled={pending || !keep || !remove}>
        Merge
      </Button>
      <Note note={note} />
    </form>
  );
}

export function MergePairButton({ keep, remove, entity = "opportunities" }: { keep: string; remove: string; entity?: Entity }) {
  const { pending, note, run } = useRun();
  const mergeAction = ACTIONS[entity].merge;
  return (
    <span className="flex items-center gap-1">
      <Button
        size="sm"
        variant="outline"
        disabled={pending}
        onClick={() => {
          if (window.confirm("Merge the second record into the first?")) run(() => mergeAction(keep, remove));
        }}
      >
        Merge
      </Button>
      <Note note={note} />
    </span>
  );
}
