"use client";

import { Pencil, Pin, PinOff, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import type { Thread } from "@/lib/chat";
import { COACH_MODES, COACH_MODE_DESCRIPTIONS, COACH_MODE_LABELS, type CoachMode } from "@/lib/chat/constants";
import { cn } from "@/lib/utils";
import { deleteThreadAction, newThreadAction, pinThreadAction, renameThreadAction } from "@/app/dashboard/chat/actions";

/** Coach thread list (SPEC §I): pinned first; rename, pin, delete; new thread with a mode. */
export function CoachThreads({ threads, activeId }: { threads: Thread[]; activeId: string | null }) {
  const router = useRouter();
  const [mode, setMode] = useState<CoachMode>("general");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="grid content-start gap-3">
      <div className="grid gap-2 rounded-xl border p-3">
        <label htmlFor="coach-mode" className="text-sm font-medium">
          New chat
        </label>
        <NativeSelect id="coach-mode" value={mode} onChange={(e) => setMode(e.target.value as CoachMode)}>
          {COACH_MODES.map((m) => (
            <option key={m} value={m}>
              {COACH_MODE_LABELS[m]}
            </option>
          ))}
        </NativeSelect>
        <p className="text-xs text-muted-foreground">{COACH_MODE_DESCRIPTIONS[mode]}</p>
        <Button
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await newThreadAction("coach", null, mode);
              if (!r.ok) return setError(r.error);
              router.push(`/dashboard/coach?thread=${r.data.id}`);
            })
          }
        >
          <Plus aria-hidden="true" /> Start
        </Button>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
      </div>
      {threads.length ? (
        <ul className="grid gap-1" aria-label="Coach chats">
          {threads.map((t) => (
            <li key={t.id} className={cn("group flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm", t.id === activeId ? "bg-muted" : "hover:bg-muted/60")}>
              <Link href={`/dashboard/coach?thread=${t.id}`} aria-current={t.id === activeId ? "page" : undefined} className="min-w-0 flex-1 truncate">
                {t.pinned ? <Pin className="mr-1 inline size-3" aria-label="Pinned" /> : null}
                {t.title}
                <span className="block text-xs text-muted-foreground">{t.mode ? COACH_MODE_LABELS[t.mode as CoachMode] : ""}</span>
              </Link>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`Rename ${t.title}`}
                onClick={() => {
                  const title = window.prompt("Rename chat", t.title);
                  if (title) start(async () => void (await renameThreadAction(t.id, title), router.refresh()));
                }}
              >
                <Pencil aria-hidden="true" />
              </Button>
              <Button size="icon-sm" variant="ghost" aria-label={t.pinned ? `Unpin ${t.title}` : `Pin ${t.title}`} onClick={() => start(async () => void (await pinThreadAction(t.id, !t.pinned), router.refresh()))}>
                {t.pinned ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />}
              </Button>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`Delete ${t.title}`}
                onClick={() => {
                  if (!window.confirm(`Delete "${t.title}"?`)) return;
                  start(async () => {
                    await deleteThreadAction(t.id);
                    router.push("/dashboard/coach");
                    router.refresh();
                  });
                }}
              >
                <Trash2 aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No chats yet. Pick a mode and start one.</p>
      )}
    </div>
  );
}
