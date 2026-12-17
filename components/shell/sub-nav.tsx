"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export type SubNavLink = { href: string; label: string; exact?: boolean };

/**
 * Tab-style navigation for a section layout. Layouts are not re-rendered when moving
 * between sibling pages, so the active tab must come from the live client pathname,
 * not from the request that first rendered the layout.
 */
export function SubNav({ label, links, variant }: { label: string; links: SubNavLink[]; variant: "pills" | "tabs" }) {
  const pathname = usePathname() ?? "";
  const isActive = (l: SubNavLink) => (l.exact ? pathname === l.href : pathname === l.href || pathname.startsWith(`${l.href}/`));
  const navClass = variant === "pills" ? "flex flex-wrap gap-2" : "-mx-1 flex gap-1 overflow-x-auto border-b px-1";
  const linkClass =
    variant === "pills"
      ? "rounded-full border px-3 py-1 text-sm text-muted-foreground hover:text-foreground aria-[current=page]:border-primary aria-[current=page]:bg-primary/10 aria-[current=page]:text-foreground"
      : "-mb-px shrink-0 border-b-2 border-transparent px-3 py-2 text-sm whitespace-nowrap text-muted-foreground hover:text-foreground aria-[current=page]:border-primary aria-[current=page]:font-medium aria-[current=page]:text-foreground";
  return (
    <nav aria-label={label} className={navClass}>
      {links.map((l) => (
        <Link key={l.href} href={l.href} aria-current={isActive(l) ? "page" : undefined} className={linkClass}>
          {l.label}
        </Link>
      ))}
    </nav>
  );
}
