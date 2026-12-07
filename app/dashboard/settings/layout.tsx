import { headers } from "next/headers";
import Link from "next/link";

const LINKS = [
  { href: "/dashboard/settings", label: "Account", exact: true },
  { href: "/dashboard/settings/security", label: "Security" },
  { href: "/dashboard/settings/api-keys", label: "API keys" },
  { href: "/dashboard/settings/mailboxes", label: "Mailboxes" },
  { href: "/dashboard/settings/notifications", label: "Notifications" },
  { href: "/dashboard/settings/appearance", label: "Appearance" },
  { href: "/dashboard/settings/data", label: "Data and privacy" },
];

/** Settings sub-navigation (SPEC §D.3). Each page resolves the user itself. */
export default async function SettingsLayout({ children }: LayoutProps<"/dashboard/settings">) {
  const pathname = (await headers()).get("x-pathname") ?? "";
  return (
    <div className="grid gap-6">
      <nav aria-label="Settings" className="-mx-1 flex gap-1 overflow-x-auto border-b px-1">
        {LINKS.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            aria-current={(l.exact ? pathname === l.href : pathname.startsWith(l.href)) ? "page" : undefined}
            className="-mb-px shrink-0 border-b-2 border-transparent px-3 py-2 text-sm whitespace-nowrap text-muted-foreground hover:text-foreground aria-[current=page]:border-primary aria-[current=page]:font-medium aria-[current=page]:text-foreground"
          >
            {l.label}
          </Link>
        ))}
      </nav>
      {children}
    </div>
  );
}
