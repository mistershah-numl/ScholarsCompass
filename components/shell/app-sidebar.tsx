"use client";

import { Dialog } from "@base-ui/react/dialog";
import {
  Bell,
  CalendarClock,
  Compass,
  CreditCard,
  FileText,
  FolderKanban,
  HeartPulse,
  MessagesSquare,
  NotebookPen,
  Wallet,
  SquareKanban,
  Library,
  DoorOpen,
  Globe,
  GraduationCap,
  House,
  KeyRound,
  LayoutDashboard,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  ScrollText,
  Settings,
  Sparkles,
  UserRound,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { writeSidebarCookie } from "./sidebar-cookie";

const ICONS = {
  home: House,
  profile: UserRound,
  settings: Settings,
  keys: KeyRound,
  bell: Bell,
  overview: LayoutDashboard,
  users: Users,
  ai: Sparkles,
  audit: ScrollText,
  access: DoorOpen,
  site: Globe,
  opportunities: Compass,
  professors: GraduationCap,
  applications: SquareKanban,
  deadlines: CalendarClock,
  catalog: Library,
  coach: MessagesSquare,
  documents: FileText,
  projects: FolderKanban,
  cvs: NotebookPen,
  plans: CreditCard,
  payments: Wallet,
  health: HeartPulse,
} satisfies Record<string, LucideIcon>;

export type NavItem = { href: string; label: string; icon: keyof typeof ICONS; exact?: boolean; badge?: number; exclude?: string[] };
export type NavSection = { label: string; items: NavItem[] };

function isActive(pathname: string, item: NavItem) {
  if (item.exclude?.some((p) => pathname.startsWith(p))) return false;
  return item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);
}

function NavList({ sections, collapsed, onNavigate }: { sections: NavSection[]; collapsed: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <div className="grid gap-5">
      {sections.map((section) => (
        <div key={section.label} className="grid gap-1">
          <p className={cn("px-3 text-xs font-medium tracking-wide text-muted-foreground uppercase", collapsed && "sr-only")}>{section.label}</p>
          <ul className="grid gap-0.5">
            {section.items.map((item) => {
              const Icon = ICONS[item.icon];
              const active = isActive(pathname, item);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    title={collapsed ? item.label : undefined}
                    className={cn(
                      "relative flex h-9 items-center gap-3 rounded-lg px-3 text-sm text-muted-foreground hover:bg-muted hover:text-foreground",
                      "aria-[current=page]:bg-primary/15 aria-[current=page]:font-medium aria-[current=page]:text-foreground",
                      collapsed && "justify-center px-0",
                    )}
                  >
                    <Icon className={cn("size-4 shrink-0", active && "text-primary")} aria-hidden="true" />
                    <span className={cn("truncate", collapsed && "sr-only")}>{item.label}</span>
                    {item.badge ? (
                      <span
                        className={cn(
                          "ml-auto min-w-5 rounded-full bg-primary px-1.5 text-center text-[11px] leading-5 font-semibold text-primary-foreground",
                          collapsed && "absolute top-0.5 right-1 ml-0 min-w-4 px-1 text-[10px] leading-4",
                        )}
                      >
                        {item.badge > 99 ? "99+" : item.badge}
                      </span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

/**
 * Collapsible sidebar (desktop) and drawer (mobile), SPEC §C.1. The collapsed state
 * is kept in a cookie so the server renders the right width with no layout jump.
 */
export function AppSidebar({ sections, brand, footer, initialCollapsed }: { sections: NavSection[]; brand: ReactNode; footer?: ReactNode; initialCollapsed: boolean }) {
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    writeSidebarCookie(next);
  };
  return (
    <aside
      className={cn("sticky top-0 hidden h-svh shrink-0 flex-col border-r bg-sidebar transition-[width] duration-200 motion-reduce:transition-none md:flex", collapsed ? "w-16" : "w-60")}
      aria-label="Sidebar"
    >
      <div className={cn("flex h-14 items-center border-b px-3", collapsed ? "justify-center" : "justify-between")}>
        {collapsed ? null : <div className="min-w-0 truncate">{brand}</div>}
        <button
          type="button"
          onClick={toggle}
          className="rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground"
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-expanded={!collapsed}
        >
          {collapsed ? <PanelLeftOpen className="size-4" aria-hidden="true" /> : <PanelLeftClose className="size-4" aria-hidden="true" />}
        </button>
      </div>
      <nav aria-label="Main" className="flex-1 overflow-y-auto p-2">
        <NavList sections={sections} collapsed={collapsed} />
      </nav>
      {footer && !collapsed ? <div className="border-t p-3">{footer}</div> : null}
    </aside>
  );
}

export function MobileNav({ sections, brand, footer }: { sections: NavSection[]; brand: ReactNode; footer?: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger className="rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground md:hidden" aria-label="Open menu">
        <Menu className="size-5" aria-hidden="true" />
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-black/40 transition-opacity data-[ending-style]:opacity-0 data-[starting-style]:opacity-0" />
        <Dialog.Popup className="fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col bg-sidebar shadow-xl transition-transform data-[ending-style]:-translate-x-full data-[starting-style]:-translate-x-full motion-reduce:transition-none">
          <div className="flex h-14 items-center justify-between border-b px-3">
            <Dialog.Title className="min-w-0 truncate">{brand}</Dialog.Title>
            <Dialog.Close className="rounded-md p-2 text-muted-foreground hover:bg-muted" aria-label="Close menu">
              <X className="size-4" aria-hidden="true" />
            </Dialog.Close>
          </div>
          <nav aria-label="Main" className="flex-1 overflow-y-auto p-2">
            <NavList sections={sections} collapsed={false} onNavigate={() => setOpen(false)} />
          </nav>
          {footer ? <div className="border-t p-3">{footer}</div> : null}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
