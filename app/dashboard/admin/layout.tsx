import { headers } from "next/headers";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth/guards";

const LINKS = [
  { href: "/dashboard/admin", label: "Overview", exact: true },
  { href: "/dashboard/admin/users", label: "Users" },
  { href: "/dashboard/admin/ai", label: "AI" },
  { href: "/dashboard/admin/audit", label: "Audit log" },
  { href: "/dashboard/admin/access", label: "Access" },
  { href: "/dashboard/admin/site", label: "Site settings" },
];

/** Admin area. Non-admins get a 404 from requireAdmin (BP §8.3). */
export default async function AdminLayout({ children }: LayoutProps<"/dashboard/admin">) {
  const pathname = (await headers()).get("x-pathname") ?? "";
  await requireAdmin({ next: pathname });
  return (
    <div className="grid gap-6">
      <nav aria-label="Admin" className="flex flex-wrap gap-1 border-b">
        {LINKS.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            aria-current={(l.exact ? pathname === l.href : pathname.startsWith(l.href)) ? "page" : undefined}
            className="-mb-px border-b-2 border-transparent px-3 py-2 text-sm text-muted-foreground hover:text-foreground aria-[current=page]:border-primary aria-[current=page]:font-medium aria-[current=page]:text-foreground"
          >
            {l.label}
          </Link>
        ))}
      </nav>
      {children}
    </div>
  );
}
