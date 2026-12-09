import { Bell } from "lucide-react";
import { cookies, headers } from "next/headers";
import { pendingPaymentCount } from "@/lib/plans";
import { ViewAsBanner } from "@/components/admin/view-as-banner";
import { CommandPalette } from "@/components/search/command-palette";
import Link from "next/link";
import { SiteBrand } from "@/components/site-brand";
import { AppSidebar, MobileNav, type NavSection } from "@/components/shell/app-sidebar";
import { ThemeSync } from "@/components/shell/theme-sync";
import { UserMenu } from "@/components/user-menu";
import { requireUser } from "@/lib/auth/guards";
import { unreadNotificationCount } from "@/lib/notifications";
import { getProfile } from "@/lib/profile";
import { openReportCount } from "@/lib/opportunities/admin";
import { openProfReportCount } from "@/lib/professors/admin";
import { SIDEBAR_COOKIE } from "@/lib/profile/constants";
import { logoutAction } from "../(public)/actions";

/** Signed-in app shell (SPEC §C): sidebar, header with notifications and account menu. */
export default async function DashboardLayout({ children }: LayoutProps<"/dashboard">) {
  const pathname = (await headers()).get("x-pathname") ?? "/dashboard";
  const ctx = await requireUser({ next: pathname });
  const [unread, profile, cookieStore, openReports, pendingPayments] = await Promise.all([
    unreadNotificationCount(ctx.user.id),
    getProfile(ctx.user.id),
    cookies(),
    ctx.isAdmin ? Promise.all([openReportCount(), openProfReportCount()]).then(([a, b]) => a + b) : Promise.resolve(0),
    ctx.isAdmin ? pendingPaymentCount() : Promise.resolve(0),
  ]);
  const sidebarCookie = cookieStore.get(SIDEBAR_COOKIE)?.value;
  const collapsed = sidebarCookie ? sidebarCookie === "collapsed" : Boolean(profile.preferences.sidebarCollapsed);

  const sections: NavSection[] = [
    {
      label: "Main",
      items: [
        { href: "/dashboard", label: "Home", icon: "home", exact: true },
        { href: "/dashboard/opportunities", label: "Opportunities", icon: "opportunities" },
        { href: "/dashboard/professors", label: "Professors", icon: "professors" },
        { href: "/dashboard/applications", label: "Applications", icon: "applications" },
        { href: "/dashboard/deadlines", label: "Deadlines", icon: "deadlines" },
        { href: "/dashboard/coach", label: "Coach", icon: "coach" },
        { href: "/dashboard/documents", label: "Documents", icon: "documents" },
        { href: "/dashboard/projects", label: "Projects", icon: "projects" },
        { href: "/dashboard/cvs", label: "CVs and drafts", icon: "cvs" },
        { href: "/dashboard/profile", label: "Profile", icon: "profile" },
      ],
    },
    {
      label: "Account",
      items: [
        { href: "/dashboard/notifications", label: "Notifications", icon: "bell", badge: unread },
        { href: "/dashboard/plans", label: "Plans and credits", icon: "plans" },
        { href: "/dashboard/settings/api-keys", label: "API keys", icon: "keys" },
        { href: "/dashboard/settings", label: "Settings", icon: "settings", exclude: ["/dashboard/settings/api-keys"] },
      ],
    },
    ...(ctx.isAdmin
      ? [
          {
            label: "Admin",
            items: [
              { href: "/dashboard/admin", label: "Overview", icon: "overview", exact: true },
              { href: "/dashboard/admin/users", label: "Users", icon: "users" },
              { href: "/dashboard/admin/catalog", label: "Catalog", icon: "catalog", badge: openReports },
              { href: "/dashboard/admin/ai", label: "AI", icon: "ai" },
              { href: "/dashboard/admin/payments", label: "Payments", icon: "payments", badge: pendingPayments },
              { href: "/dashboard/admin/plans", label: "Plans", icon: "plans" },
              { href: "/dashboard/admin/credits", label: "Credits", icon: "plans" },
              { href: "/dashboard/admin/system", label: "System", icon: "health" },
              { href: "/dashboard/admin/audit", label: "Audit log", icon: "audit" },
              { href: "/dashboard/admin/access", label: "Access", icon: "access" },
              { href: "/dashboard/admin/site", label: "Site settings", icon: "site" },
            ],
          } satisfies NavSection,
        ]
      : []),
  ];

  const brand = <SiteBrand settings={ctx.settings} href="/dashboard" />;
  const footer = profile.onboardedAt ? null : (
    <Link href="/onboarding" className="block rounded-lg border border-primary/40 bg-primary/5 p-3 text-xs hover:border-primary">
      <span className="block font-medium">Finish your profile</span>
      <span className="text-muted-foreground">Step {Math.min(profile.onboardingStep, 4)} of 4</span>
    </Link>
  );

  return (
    <div className="flex min-h-svh">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:shadow">
        Skip to content
      </a>
      <ThemeSync theme={profile.preferences.theme} />
      <AppSidebar sections={sections} brand={brand} footer={footer} initialCollapsed={collapsed} />
      <div className="flex min-w-0 flex-1 flex-col">
        {ctx.impersonator ? (
          <ViewAsBanner name={ctx.user.name} email={ctx.user.email} writeMode={ctx.impersonator.writeMode} writeRequested={ctx.impersonator.writeRequested} isOwner={ctx.impersonator.role === "owner"} />
        ) : null}
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/95 px-4 backdrop-blur">
          <MobileNav sections={sections} brand={brand} footer={footer} />
          <div className="md:hidden">{brand}</div>
          <div className="ml-auto flex items-center gap-1">
            <CommandPalette isAdmin={ctx.isAdmin} />
            <Link
              href="/dashboard/notifications"
              aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
              className="relative rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <Bell className="size-4" aria-hidden="true" />
              {unread ? (
                <span
                  className="absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-primary px-1 text-center text-[10px] leading-4 font-semibold text-primary-foreground"
                  data-testid="unread-count"
                >
                  {unread > 99 ? "99+" : unread}
                </span>
              ) : null}
            </Link>
            <UserMenu name={ctx.user.name} email={ctx.user.email} role={ctx.user.role} logout={logoutAction} />
          </div>
        </header>
        {ctx.settings.maintenanceMode && ctx.isAdmin ? (
          <div role="status" className="bg-amber-100 px-4 py-2 text-center text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100">
            Maintenance mode is on. Only administrators can use the site.
          </div>
        ) : null}
        <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 md:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
