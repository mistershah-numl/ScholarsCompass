import { headers } from "next/headers";
import { Bell } from "lucide-react";
import Link from "next/link";
import { SiteBrand } from "@/components/site-brand";
import { UserMenu } from "@/components/user-menu";
import { requireUser } from "@/lib/auth/guards";
import { unreadNotificationCount } from "@/lib/notifications";
import { logoutAction } from "../(public)/actions";

/**
 * Signed-in frame. Phase 3 replaces this header with the full collapsible
 * sidebar shell; the guard stays the same.
 */
export default async function DashboardLayout({ children }: LayoutProps<"/dashboard">) {
  const pathname = (await headers()).get("x-pathname") ?? "/dashboard";
  const ctx = await requireUser({ next: pathname });
  const nav = [
    { href: "/dashboard", label: "Home" },
    { href: "/dashboard/settings/api-keys", label: "API keys" },
    { href: "/dashboard/settings/security", label: "Security" },
    ...(ctx.isAdmin ? [{ href: "/dashboard/admin", label: "Admin" }] : []),
  ];
  const unread = await unreadNotificationCount(ctx.user.id);
  return (
    <div className="flex min-h-svh flex-col">
      <header className="border-b">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-6 px-4">
          <SiteBrand settings={ctx.settings} href="/dashboard" />
          <nav aria-label="Main" className="flex gap-4 text-sm">
            {nav.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                aria-current={pathname === item.href || (item.href !== "/dashboard" && pathname.startsWith(item.href)) ? "page" : undefined}
                className="text-muted-foreground hover:text-foreground aria-[current=page]:font-medium aria-[current=page]:text-foreground"
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <Link
              href="/dashboard/notifications"
              aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
              className="relative rounded-md p-2 text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <Bell className="size-4" aria-hidden="true" />
              {unread ? (
                <span className="absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-primary px-1 text-center text-[10px] leading-4 font-semibold text-primary-foreground" data-testid="unread-count">
                  {unread > 99 ? "99+" : unread}
                </span>
              ) : null}
            </Link>
            <UserMenu name={ctx.user.name} email={ctx.user.email} role={ctx.user.role} logout={logoutAction} />
          </div>
        </div>
      </header>
      {ctx.settings.maintenanceMode && ctx.isAdmin ? (
        <div role="status" className="bg-amber-100 px-4 py-2 text-center text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100">
          Maintenance mode is on. Only administrators can use the site.
        </div>
      ) : null}
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">{children}</main>
    </div>
  );
}
