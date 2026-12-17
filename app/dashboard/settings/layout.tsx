import { SubNav } from "@/components/shell/sub-nav";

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
export default function SettingsLayout({ children }: LayoutProps<"/dashboard/settings">) {
  return (
    <div className="grid gap-6">
      <SubNav label="Settings" links={LINKS} variant="tabs" />
      {children}
    </div>
  );
}
