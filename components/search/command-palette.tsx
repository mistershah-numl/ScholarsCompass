"use client";

import { Dialog } from "@base-ui/react/dialog";
import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { SearchHit } from "@/lib/search";
import { globalSearchAction } from "@/app/dashboard/search/actions";

type Item = SearchHit & { key: string };

const PAGES: SearchHit[] = [
  { group: "Go to", title: "Home", href: "/dashboard" },
  { group: "Go to", title: "Opportunities", href: "/dashboard/opportunities" },
  { group: "Go to", title: "Professors", href: "/dashboard/professors" },
  { group: "Go to", title: "Applications", href: "/dashboard/applications" },
  { group: "Go to", title: "Deadlines", href: "/dashboard/deadlines" },
  { group: "Go to", title: "Coach", href: "/dashboard/coach" },
  { group: "Go to", title: "Documents", href: "/dashboard/documents" },
  { group: "Go to", title: "Projects", href: "/dashboard/projects" },
  { group: "Go to", title: "CVs and drafts", href: "/dashboard/cvs" },
  { group: "Go to", title: "Plans and credits", href: "/dashboard/plans" },
  { group: "Go to", title: "Profile", href: "/dashboard/profile" },
  { group: "Go to", title: "Settings", href: "/dashboard/settings" },
  { group: "Actions", title: "Add an opportunity", href: "/dashboard/opportunities/new" },
  { group: "Actions", title: "Add a professor", href: "/dashboard/professors/new" },
  { group: "Actions", title: "New project", href: "/dashboard/projects/new" },
  { group: "Actions", title: "New CV", href: "/dashboard/cvs/new" },
  { group: "Actions", title: "Upload a document", href: "/dashboard/documents" },
  { group: "Actions", title: "Import from a spreadsheet", href: "/dashboard/import" },
];

/** Global search (SPEC §O.1): Ctrl/⌘+K, grouped results, arrow keys and Enter. */
export function CommandPalette({ isAdmin }: { isAdmin: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [active, setActive] = useState(0);
  const seq = useRef(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return;
    const n = ++seq.current;
    const t = setTimeout(async () => {
      const r = await globalSearchAction(term);
      if (n === seq.current && r.ok) setHits(r.data);
    }, 200);
    return () => clearTimeout(t);
  }, [q]);

  const items: Item[] = useMemo(() => {
    const term = q.trim().toLowerCase();
    const pages = [...PAGES, ...(isAdmin ? [{ group: "Go to", title: "Admin overview", href: "/dashboard/admin" }] : [])].filter((p) => !term || p.title.toLowerCase().includes(term));
    return [...(term.length >= 2 ? hits : []), ...pages].map((h, i) => ({ ...h, key: `${h.href}-${i}` }));
  }, [hits, q, isAdmin]);

  const go = (item: Item | undefined) => {
    if (!item || !item.href.startsWith("/")) return;
    setOpen(false);
    setQ("");
    setHits([]);
    router.push(item.href);
  };

  const groups = items.reduce<Record<string, Item[]>>((acc, it) => {
    (acc[it.group] ??= []).push(it);
    return acc;
  }, {});
  const flat = Object.values(groups).flat();

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) {
          setQ("");
          setHits([]);
        }
      }}
    >
      <Dialog.Trigger className="flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-sm text-muted-foreground hover:text-foreground" aria-label="Search (Ctrl+K)">
        <Search className="size-4" aria-hidden="true" />
        <span className="hidden sm:inline">Search</span>
        <kbd className="hidden rounded border px-1 text-[10px] sm:inline">Ctrl K</kbd>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-black/40" />
        <Dialog.Popup className="fixed top-[12vh] left-1/2 z-50 grid w-[min(40rem,calc(100vw-2rem))] -translate-x-1/2 gap-2 rounded-xl border bg-background p-3 shadow-xl">
          <Dialog.Title className="sr-only">Search</Dialog.Title>
          <input
            autoFocus
            role="combobox"
            aria-expanded="true"
            aria-controls="search-results"
            aria-activedescendant={flat[active] ? `sr-${active}` : undefined}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setActive(0);
              if (e.target.value.trim().length < 2) setHits([]);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((a) => Math.min(flat.length - 1, a + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((a) => Math.max(0, a - 1));
              } else if (e.key === "Enter") {
                e.preventDefault();
                go(flat[active]);
              }
            }}
            placeholder="Search your opportunities, professors, documents, CVs, notes…"
            className="h-10 w-full rounded-md border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <ul id="search-results" role="listbox" className="max-h-[60vh] overflow-y-auto">
            {flat.length === 0 ? <li className="px-2 py-6 text-center text-sm text-muted-foreground">{q.trim().length >= 2 ? "Nothing found." : "Type to search."}</li> : null}
            {Object.entries(groups).map(([group, list]) => (
              <li key={group} role="presentation">
                <p className="px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground">{group}</p>
                <ul role="presentation">
                  {list.map((it) => {
                    const idx = flat.indexOf(it);
                    return (
                      <li
                        key={it.key}
                        id={`sr-${idx}`}
                        role="option"
                        aria-selected={idx === active}
                        className={`cursor-pointer rounded-md px-2 py-1.5 text-sm ${idx === active ? "bg-muted" : ""}`}
                        onMouseEnter={() => setActive(idx)}
                        onClick={() => go(it)}
                      >
                        <span className="block truncate">{it.title}</span>
                        {it.subtitle ? <span className="block truncate text-xs text-muted-foreground">{it.subtitle}</span> : null}
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ul>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
