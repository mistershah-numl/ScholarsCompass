"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { APPLICATION_STATUSES, APPLICATION_STATUS_LABELS, PRIORITIES } from "@/lib/opportunities/constants";
import { countdownLabel, daysUntil } from "@/lib/opportunities/dates";
import { bulkAction } from "@/app/dashboard/opportunities/actions";
import type { BoardCard } from "./kanban";

/** Table view of applications with bulk actions (SPEC §F.8). */
export function ApplicationsList({ cards, nowIso, archived }: { cards: BoardCard[]; nowIso: string; archived: boolean }) {
  const router = useRouter();
  const now = new Date(nowIso);
  const [selected, setSelected] = useState<string[]>([]);
  const [status, setStatus] = useState("");
  const [priority, setPriority] = useState("");
  const [pending, start] = useTransition();
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const run = (input: Record<string, unknown>) =>
    start(async () => {
      const r = await bulkAction({ ids: selected, ...input });
      setNote(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error });
      if (r.ok) {
        setSelected([]);
        router.refresh();
      }
    });
  const all = selected.length === cards.length && cards.length > 0;
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2 rounded-lg border p-2 text-sm" role="toolbar" aria-label="Bulk actions">
        <span className="px-1 text-muted-foreground">{selected.length} selected</span>
        <label htmlFor="bulk-status" className="sr-only">
          New status
        </label>
        <NativeSelect id="bulk-status" value={status} onChange={(e) => setStatus(e.target.value)} className="h-8 w-40 text-xs">
          <option value="">Status…</option>
          {APPLICATION_STATUSES.map((s) => (
            <option key={s} value={s}>
              {APPLICATION_STATUS_LABELS[s]}
            </option>
          ))}
        </NativeSelect>
        <Button size="sm" variant="outline" disabled={!selected.length || !status || pending} onClick={() => run({ action: "status", status })}>
          Set status
        </Button>
        <label htmlFor="bulk-priority" className="sr-only">
          New priority
        </label>
        <NativeSelect id="bulk-priority" value={priority} onChange={(e) => setPriority(e.target.value)} className="h-8 w-32 text-xs capitalize">
          <option value="">Priority…</option>
          {PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </NativeSelect>
        <Button size="sm" variant="outline" disabled={!selected.length || !priority || pending} onClick={() => run({ action: "priority", priority })}>
          Set priority
        </Button>
        <Button size="sm" variant="outline" disabled={!selected.length || pending} onClick={() => run({ action: archived ? "unarchive" : "archive" })}>
          {archived ? "Restore" : "Archive"}
        </Button>
        <a
          className={buttonVariants({ size: "sm", variant: "outline", className: !selected.length ? "pointer-events-none opacity-50" : "" })}
          aria-disabled={!selected.length}
          href={`/dashboard/applications/export?${new URLSearchParams(selected.map((id) => ["id", id]))}`}
        >
          Export CSV
        </a>
      </div>
      {note ? (
        <p role="status" className={note.ok ? "text-sm" : "text-sm text-destructive"}>
          {note.text}
        </p>
      ) : null}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-8">
              <input type="checkbox" aria-label="Select all" className="accent-[var(--primary)]" checked={all} onChange={(e) => setSelected(e.target.checked ? cards.map((c) => c.id) : [])} />
            </TableHead>
            <TableHead>Opportunity</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Priority</TableHead>
            <TableHead>Next deadline</TableHead>
            <TableHead>Checklist</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {cards.map((c) => {
            const next = c.nextDeadline ? new Date(c.nextDeadline) : null;
            return (
              <TableRow key={c.id}>
                <TableCell>
                  <input
                    type="checkbox"
                    aria-label={`Select ${c.title}`}
                    className="accent-[var(--primary)]"
                    checked={selected.includes(c.id)}
                    onChange={(e) => setSelected((s) => (e.target.checked ? [...s, c.id] : s.filter((x) => x !== c.id)))}
                  />
                </TableCell>
                <TableCell>
                  <Link href={`/dashboard/opportunities/${c.opportunityId}`} className="font-medium underline-offset-4 hover:underline">
                    {c.title}
                  </Link>
                  <span className="block text-xs text-muted-foreground">
                    {c.flag} {c.institution ?? ""}
                  </span>
                </TableCell>
                <TableCell>
                  <Badge variant="secondary">{APPLICATION_STATUS_LABELS[c.status]}</Badge>
                </TableCell>
                <TableCell className="capitalize">{c.priority}</TableCell>
                <TableCell className={next && daysUntil(next, now) < 7 ? "font-medium text-destructive" : ""}>{next ? countdownLabel(next, now) : "—"}</TableCell>
                <TableCell>{c.checklistTotal ? `${c.checklistDone}/${c.checklistTotal}` : "—"}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
