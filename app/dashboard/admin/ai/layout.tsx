import { headers } from "next/headers";
import Link from "next/link";

const LINKS = [
  { href: "/dashboard/admin/ai/keys", label: "Keys" },
  { href: "/dashboard/admin/ai/policy", label: "Policy & limits" },
  { href: "/dashboard/admin/ai/models", label: "Models" },
  { href: "/dashboard/admin/ai/prices", label: "Prices" },
  { href: "/dashboard/admin/ai/usage", label: "Usage" },
  { href: "/dashboard/admin/ai/logs", label: "Logs" },
];

/** Admin → AI. The parent admin layout already enforces requireAdmin. */
export default async function AiAdminLayout({ children }: LayoutProps<"/dashboard/admin/ai">) {
  const pathname = (await headers()).get("x-pathname") ?? "";
  return (
    <div className="grid gap-6">
      <nav aria-label="AI settings" className="flex flex-wrap gap-2">
        {LINKS.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            aria-current={pathname.startsWith(l.href) ? "page" : undefined}
            className="rounded-full border px-3 py-1 text-sm text-muted-foreground hover:text-foreground aria-[current=page]:border-primary aria-[current=page]:bg-primary/10 aria-[current=page]:text-foreground"
          >
            {l.label}
          </Link>
        ))}
      </nav>
      {children}
    </div>
  );
}
