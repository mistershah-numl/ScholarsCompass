"use client";

import { X } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { Input } from "@/components/ui/input";

type Option = { value: string; label: string };

/**
 * Multi-value input with chips. With `options`, only listed values are accepted
 * (typed labels are matched case-insensitively); without, free text is allowed.
 */
export function TagInput({
  id,
  value,
  onChange,
  options,
  max,
  placeholder,
  invalid,
  describedBy,
  suggestions,
}: {
  id: string;
  value: string[];
  onChange: (value: string[]) => void;
  options?: readonly Option[];
  max?: number;
  placeholder?: string;
  invalid?: boolean;
  describedBy?: string;
  /** Free-text suggestions shown in the datalist when there are no fixed options. */
  suggestions?: readonly string[];
}) {
  const [draft, setDraft] = useState("");
  const [hint, setHint] = useState<string | null>(null);
  const listId = useId();
  const byLabel = useMemo(() => new Map((options ?? []).map((o) => [o.label.toLowerCase(), o.value])), [options]);
  const labelOf = (v: string) => options?.find((o) => o.value === v)?.label ?? v;
  const full = max !== undefined && value.length >= max;

  function add(raw: string) {
    const text = raw.trim();
    if (!text) return;
    let next = text;
    if (options) {
      const match = byLabel.get(text.toLowerCase()) ?? options.find((o) => o.value.toLowerCase() === text.toLowerCase())?.value;
      if (!match) {
        setHint(`"${text}" is not in the list.`);
        return;
      }
      next = match;
    }
    setHint(null);
    if (!value.includes(next) && !full) onChange([...value, next]);
    setDraft("");
  }

  return (
    <div className="grid gap-2">
      {value.length ? (
        <ul className="flex flex-wrap gap-1.5" aria-label="Selected">
          {value.map((v) => (
            <li key={v} className="inline-flex items-center gap-1 rounded-full border bg-muted/50 py-0.5 pr-1 pl-2.5 text-sm">
              {labelOf(v)}
              <button
                type="button"
                className="rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label={`Remove ${labelOf(v)}`}
                onClick={() => onChange(value.filter((x) => x !== v))}
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <Input
        id={id}
        list={listId}
        value={draft}
        disabled={full}
        placeholder={full ? `Maximum of ${max} reached` : placeholder}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onChange={(e) => {
          const v = e.target.value;
          // Picking a datalist option fires a change with the full label: add it straight away.
          if (options && byLabel.has(v.toLowerCase())) {
            add(v);
            return;
          }
          setDraft(v);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || (e.key === "," && !options)) {
            e.preventDefault();
            add(draft);
          } else if (e.key === "Backspace" && draft === "" && value.length) {
            onChange(value.slice(0, -1));
          }
        }}
        onBlur={() => {
          if (draft.trim()) add(draft);
        }}
      />
      <datalist id={listId}>
        {(options ?? (suggestions ?? []).map((s) => ({ value: s, label: s })))
          .filter((o) => !value.includes(o.value))
          .map((o) => (
            <option key={o.value} value={o.label} />
          ))}
      </datalist>
      {hint ? <p className="text-xs text-destructive">{hint}</p> : null}
    </div>
  );
}
