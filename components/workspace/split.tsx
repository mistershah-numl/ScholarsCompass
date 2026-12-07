"use client";

import { useRef, useState, type ReactNode } from "react";
import { saveSplitAction } from "@/app/dashboard/workspace/actions";

/**
 * The 50/50 view (SPEC §L.1): a draggable divider, remembered per user. On small
 * screens the panes become tabs.
 */
export function WorkspaceSplit({ initial, left, right, leftLabel, rightLabel }: { initial: number; left: ReactNode; right: ReactNode; leftLabel: string; rightLabel: string }) {
  const [pct, setPct] = useState(initial);
  const [tab, setTab] = useState<"left" | "right">("left");
  const box = useRef<HTMLDivElement | null>(null);
  const drag = useRef(false);
  return (
    <>
      <div className="flex gap-1 lg:hidden" role="tablist" aria-label="Workspace panes">
        {(["left", "right"] as const).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={`flex-1 rounded-md border px-3 py-1.5 text-sm ${tab === t ? "border-primary bg-primary/10" : ""}`} onClick={() => setTab(t)}>
            {t === "left" ? leftLabel : rightLabel}
          </button>
        ))}
      </div>
      <div
        ref={box}
        className="grid gap-4 lg:gap-0"
        style={{ gridTemplateColumns: undefined }}
        onPointerMove={(e) => {
          if (!drag.current || !box.current) return;
          const r = box.current.getBoundingClientRect();
          setPct(Math.min(75, Math.max(25, ((e.clientX - r.left) / r.width) * 100)));
        }}
        onPointerUp={() => {
          if (!drag.current) return;
          drag.current = false;
          void saveSplitAction(pct);
        }}
      >
        <div className="hidden lg:grid" style={{ gridTemplateColumns: `${pct}% 12px 1fr` }}>
          <div className="min-w-0 pr-3">{left}</div>
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize panes"
            aria-valuenow={Math.round(pct)}
            aria-valuemin={25}
            aria-valuemax={75}
            tabIndex={0}
            className="cursor-col-resize rounded bg-border/60 hover:bg-primary/40 focus-visible:bg-primary/60"
            onPointerDown={(e) => {
              drag.current = true;
              (e.target as HTMLElement).setPointerCapture(e.pointerId);
            }}
            onKeyDown={(e) => {
              if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
              const next = Math.min(75, Math.max(25, pct + (e.key === "ArrowLeft" ? -5 : 5)));
              setPct(next);
              void saveSplitAction(next);
            }}
          />
          <div className="min-w-0 pl-3">{right}</div>
        </div>
        <div className="lg:hidden">{tab === "left" ? left : right}</div>
      </div>
    </>
  );
}
