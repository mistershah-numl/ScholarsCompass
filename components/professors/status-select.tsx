"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { NativeSelect } from "@/components/ui/native-select";
import { OUTREACH_STATUSES, OUTREACH_STATUS_LABELS, OUTREACH_TAB_LABELS, type OutreachStatus } from "@/lib/professors/constants";
import { setStatusAction } from "@/app/dashboard/professors/actions";

/** Change an outreach status; the row moves to the tab that holds the new status. */
export function StatusSelect({ outreachId, status, label }: { outreachId: string; status: OutreachStatus; label: string }) {
  const router = useRouter();
  const [value, setValue] = useState<OutreachStatus>(status);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col gap-1">
      <label className="sr-only" htmlFor={`status-${outreachId}`}>
        {label}
      </label>
      <NativeSelect
        id={`status-${outreachId}`}
        value={value}
        disabled={pending}
        className="h-8 text-xs"
        onChange={(ev) => {
          const next = ev.target.value as OutreachStatus;
          const prev = value;
          setValue(next);
          start(async () => {
            const r = await setStatusAction(outreachId, { status: next, note: "" });
            if (r.ok) {
              setMsg(r.data ? `Moved to ${OUTREACH_TAB_LABELS[r.data.tab]}.` : null);
              router.refresh();
            } else {
              setValue(prev);
              setMsg(r.error);
            }
          });
        }}
      >
        {OUTREACH_STATUSES.map((s) => (
          <option key={s} value={s}>
            {OUTREACH_STATUS_LABELS[s]}
          </option>
        ))}
      </NativeSelect>
      {msg ? (
        <span role="status" className="text-xs text-muted-foreground">
          {msg}
        </span>
      ) : null}
    </span>
  );
}
