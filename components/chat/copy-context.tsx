"use client";

import { ClipboardCopy } from "lucide-react";
import { useState, useTransition } from "react";
import { Modal } from "@/components/forms/modal";
import { Button } from "@/components/ui/button";
import type { ChatScope } from "@/lib/chat/constants";
import type { ContextSection } from "@/lib/chat/context";
import { copyContextAction } from "@/app/dashboard/chat/actions";

/** Copy Context (SPEC §H.5): a clean Markdown block for any external AI tool, with sections the user can untick. */
export function CopyContextButton({ scope, entityId, mode }: { scope: ChatScope; entityId: string | null; mode?: "opportunity" | "professor" }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<{ title: string; sections: ContextSection[] } | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [status, setStatus] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const text = data ? [`# ${data.title}`, ...data.sections.filter((s) => picked.has(s.key)).map((s) => `## ${s.label}\n${s.markdown}`)].join("\n\n") : "";
  return (
    <Modal
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        setStatus(null);
        if (o && !data)
          start(async () => {
            const r = await copyContextAction(scope, entityId, mode ?? null);
            if (!r.ok) return setStatus(r.error);
            setData(r.data);
            setPicked(new Set(r.data.sections.map((s) => s.key)));
          });
      }}
      title="Copy context"
      description="A Markdown summary to paste into any AI tool. It never includes keys or other people's data."
      trigger={
        <Button variant="outline">
          <ClipboardCopy aria-hidden="true" /> Copy context
        </Button>
      }
    >
      {pending && !data ? <p className="text-sm text-muted-foreground">Preparing…</p> : null}
      {data ? (
        <div className="grid gap-3">
          <fieldset className="grid gap-1.5">
            <legend className="mb-1 text-sm font-medium">Include</legend>
            {data.sections.map((s) => (
              <label key={s.key} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--primary)]"
                  checked={picked.has(s.key)}
                  onChange={(e) => {
                    const next = new Set(picked);
                    if (e.target.checked) next.add(s.key);
                    else next.delete(s.key);
                    setPicked(next);
                  }}
                />
                {s.label}
              </label>
            ))}
          </fieldset>
          <pre className="max-h-64 overflow-auto rounded-md bg-muted p-3 text-xs whitespace-pre-wrap">{text}</pre>
          <Button
            onClick={async () => {
              await navigator.clipboard.writeText(text);
              setStatus("Copied to the clipboard.");
            }}
          >
            Copy
          </Button>
        </div>
      ) : null}
      {status ? (
        <p role="status" className="text-sm">
          {status}
        </p>
      ) : null}
    </Modal>
  );
}
