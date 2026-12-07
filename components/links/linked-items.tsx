"use client";

import { Link2, Star, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { LINK_TYPE_LABELS, linkAllowed, type LinkType } from "@/lib/links/constants";
import { addLinkAction, removeLinkAction, searchLinkableAction, setHighlightAction } from "@/app/dashboard/links/actions";

export type LinkedRow = { linkId: string; type: LinkType; id: string; title: string; href: string; highlight: boolean };

/** "Linked items" with a type-ahead picker (SPEC §K.2). Links show on both sides. */
export function LinkedItems({ from, items, types }: { from: { type: LinkType; id: string }; items: LinkedRow[]; types: LinkType[] }) {
  const router = useRouter();
  const allowed = types.filter((t) => linkAllowed(from.type, t));
  const [type, setType] = useState<LinkType>(allowed[0] ?? "project");
  const [q, setQ] = useState("");
  const [results, setResults] = useState<{ id: string; title: string }[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const highlightable = from.type === "opportunity" || from.type === "professor";
  return (
    <div className="grid gap-3 text-sm">
      {items.length ? (
        <ul className="grid gap-1.5">
          {items.map((i) => (
            <li key={i.linkId} className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">{LINK_TYPE_LABELS[i.type]}</span>
              <Link href={i.href} className="min-w-0 flex-1 truncate underline-offset-4 hover:underline">
                {i.title}
              </Link>
              {highlightable && i.type === "project" ? (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-pressed={i.highlight}
                  aria-label={i.highlight ? `Don't highlight ${i.title} when tailoring` : `Highlight ${i.title} when tailoring`}
                  title="Highlight when tailoring"
                  onClick={() => start(async () => void (await setHighlightAction(i.linkId, !i.highlight), router.refresh()))}
                >
                  <Star aria-hidden="true" className={i.highlight ? "fill-current" : ""} />
                </Button>
              ) : null}
              <Button size="icon-sm" variant="ghost" aria-label={`Remove link to ${i.title}`} onClick={() => start(async () => void (await removeLinkAction(i.linkId), router.refresh()))}>
                <X aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground">Nothing linked yet.</p>
      )}
      {allowed.length ? (
        <form
          className="grid gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const r = await searchLinkableAction(type, q);
              setResults(r.ok ? r.data : []);
            });
          }}
        >
          <div className="flex gap-2">
            <label className="sr-only" htmlFor={`link-type-${from.id}`}>
              Type
            </label>
            <NativeSelect id={`link-type-${from.id}`} value={type} onChange={(e) => setType(e.target.value as LinkType)}>
              {allowed.map((t) => (
                <option key={t} value={t}>
                  {LINK_TYPE_LABELS[t]}
                </option>
              ))}
            </NativeSelect>
            <label className="sr-only" htmlFor={`link-q-${from.id}`}>
              Search
            </label>
            <Input id={`link-q-${from.id}`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search to link…" />
            <Button type="submit" variant="outline" disabled={pending}>
              <Link2 aria-hidden="true" /> Find
            </Button>
          </div>
          {results ? (
            results.length ? (
              <ul className="grid gap-1">
                {results.map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      className="w-full rounded-md px-2 py-1 text-left hover:bg-muted"
                      disabled={pending}
                      onClick={() =>
                        start(async () => {
                          const res = await addLinkAction(from, { type, id: r.id });
                          setNote(res.ok ? null : res.error);
                          if (res.ok) {
                            setResults(null);
                            setQ("");
                            router.refresh();
                          }
                        })
                      }
                    >
                      {r.title}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">No match.</p>
            )
          ) : null}
          {note ? (
            <p role="alert" className="text-destructive">
              {note}
            </p>
          ) : null}
        </form>
      ) : null}
    </div>
  );
}
