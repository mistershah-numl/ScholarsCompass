"use client";

import { Check, Link2, Search, Unlink, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Modal } from "@/components/forms/modal";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ActionResult } from "@/lib/forms/result";
import { OUTREACH_STATUS_LABELS, type OutreachStatus } from "@/lib/professors/constants";
import {
  acceptSuggestionAction,
  dismissSuggestionAction,
  findCorrectedEmailAction,
  linkThreadAction,
  searchLinkCandidatesAction,
  unlinkThreadAction,
} from "@/app/dashboard/professors/mailbox/actions";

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

export function ThreadActions({
  threadId,
  recipient,
  suggestion,
  linked,
  canFindAddress,
  hideLinking = false,
}: {
  threadId: string;
  recipient: string;
  suggestion: { status: OutreachStatus } | null;
  linked: { professorId: string; name: string } | null;
  canFindAddress: boolean;
  hideLinking?: boolean;
}) {
  const { pending, note, run } = useRun();
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {suggestion ? (
          <>
            <Button size="sm" disabled={pending} onClick={() => run(() => acceptSuggestionAction(threadId))}>
              <Check aria-hidden="true" /> Set status to {OUTREACH_STATUS_LABELS[suggestion.status]}
            </Button>
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => dismissSuggestionAction(threadId))} aria-label={`Dismiss the suggestion for ${recipient}`}>
              <X aria-hidden="true" /> Dismiss
            </Button>
          </>
        ) : null}
        {hideLinking ? null : linked ? (
          <>
            <Link href={`/dashboard/professors/${linked.professorId}?view=outreach`} className={buttonVariants({ size: "sm", variant: "outline" })}>
              Open {linked.name}
            </Link>
            <Button
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={() => {
                if (window.confirm(`Unlink these emails from ${linked.name}? The imported entries are removed from their timeline.`)) run(() => unlinkThreadAction(threadId));
              }}
            >
              <Unlink aria-hidden="true" /> Unlink
            </Button>
          </>
        ) : (
          <>
            <LinkPicker threadId={threadId} recipient={recipient} />
            <Link href={`/dashboard/professors/new?thread=${threadId}`} className={buttonVariants({ size: "sm", variant: "outline" })}>
              Add as professor
            </Link>
          </>
        )}
        {canFindAddress ? (
          <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => findCorrectedEmailAction(threadId))}>
            <Search aria-hidden="true" /> Find current address
          </Button>
        ) : null}
      </div>
      {note ? (
        <p role="status" className={note.ok ? "text-sm" : "text-sm text-destructive"}>
          {note.text}
        </p>
      ) : null}
    </div>
  );
}

function LinkPicker({ threadId, recipient }: { threadId: string; recipient: string }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<{ id: string; fullName: string; university: string; own: boolean }[] | null>(null);
  const [searching, startSearch] = useTransition();
  const { pending, note, run } = useRun();
  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      title="Link to a professor"
      description={`Pick who ${recipient} is. Their emails move onto that professor's outreach timeline.`}
      trigger={
        <Button size="sm" variant="outline">
          <Link2 aria-hidden="true" /> Link to professor
        </Button>
      }
    >
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          startSearch(async () => {
            const r = await searchLinkCandidatesAction(q);
            setResults(r.ok ? r.data : []);
          });
        }}
      >
        <label htmlFor={`link-q-${threadId}`} className="sr-only">
          Name or university
        </label>
        <Input id={`link-q-${threadId}`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or university" />
        <Button type="submit" variant="outline" disabled={searching}>
          Search
        </Button>
      </form>
      {results === null ? null : results.length === 0 ? (
        <p className="text-sm text-muted-foreground">No professor matches. Use Add as professor instead.</p>
      ) : (
        <ul className="grid gap-1">
          {results.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                disabled={pending}
                className="w-full rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted"
                onClick={() => run(() => linkThreadAction(threadId, r.id), () => setOpen(false))}
              >
                <span className="font-medium">{r.fullName}</span> <span className="text-muted-foreground">· {r.university}</span>
                {r.own ? <span className="text-muted-foreground"> · added by you</span> : null}
              </button>
            </li>
          ))}
        </ul>
      )}
      {note && !note.ok ? (
        <p role="alert" className="text-sm text-destructive">
          {note.text}
        </p>
      ) : null}
    </Modal>
  );
}
