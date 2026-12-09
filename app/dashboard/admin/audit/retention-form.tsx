"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { saveAuditRetentionAction } from "./actions";

export function AuditRetentionForm({ days }: { days: number | null }) {
  const [value, setValue] = useState(days ? String(days) : "");
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap items-end gap-2 text-sm">
      <label className="grid gap-1">
        Keep audit events for (days)
        <Input inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} placeholder="Forever" className="w-32" />
      </label>
      <Button variant="outline" disabled={pending} onClick={() => start(async () => {
        const r = await saveAuditRetentionAction(value);
        setNote(r.ok ? { ok: true, text: r.message ?? "Saved." } : { ok: false, text: r.error });
      })}>
        Save
      </Button>
      {note ? <span role="status" className={note.ok ? "" : "text-destructive"}>{note.text}</span> : null}
    </div>
  );
}
