"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/forms/result";
import { retryJobAction, revokeAllSessionsAction, rotateMasterKeyAction, setMaintenanceAction } from "./actions";

function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  return {
    pending,
    note,
    run: (fn: () => Promise<ActionResult<unknown>>) =>
      start(async () => {
        const r = await fn();
        if (!r.ok && r.code === "fresh_mfa_required") {
          router.push(`/two-factor/verify?next=${encodeURIComponent("/dashboard/admin/system")}`);
          return;
        }
        setNote(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error });
        router.refresh();
      }),
  };
}

export function RetryButton({ kind, id }: { kind: "document" | "compile" | "mailbox"; id: string }) {
  const { pending, note, run } = useRun();
  return (
    <span className="inline-flex items-center gap-2">
      <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => retryJobAction(kind, id))}>
        Retry
      </Button>
      {note ? <span className={note.ok ? "text-xs" : "text-xs text-destructive"}>{note.text}</span> : null}
    </span>
  );
}

export function DangerZone({ maintenance }: { maintenance: boolean }) {
  const { pending, note, run } = useRun();
  return (
    <div className="grid gap-3 text-sm">
      <p className="text-muted-foreground">Each action needs a two-factor code from the last 10 minutes and is recorded in the audit log.</p>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          disabled={pending}
          onClick={() => {
            if (window.confirm(maintenance ? "Turn maintenance mode off?" : "Turn maintenance mode on? Only administrators will be able to use the site.")) run(() => setMaintenanceAction(!maintenance));
          }}
        >
          {maintenance ? "Turn maintenance off" : "Turn maintenance on"}
        </Button>
        <Button
          variant="destructive"
          disabled={pending}
          onClick={() => {
            if (window.confirm("Sign out every user, including other administrators? Your own session stays.")) run(() => revokeAllSessionsAction());
          }}
        >
          Revoke all sessions
        </Button>
        <Button
          variant="destructive"
          disabled={pending}
          onClick={() => {
            if (window.confirm("Re-seal every stored secret with the current master key? Do this after changing KEY_ENCRYPTION_SECRET (keep the old key in KEY_ENCRYPTION_PREVIOUS until it finishes).")) run(() => rotateMasterKeyAction());
          }}
        >
          Rotate master key
        </Button>
      </div>
      {note ? (
        <p role="status" className={note.ok ? "" : "text-destructive"}>
          {note.text}
        </p>
      ) : null}
    </div>
  );
}
