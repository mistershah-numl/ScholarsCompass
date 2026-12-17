import { SubNav } from "@/components/shell/sub-nav";

const LINKS = [
  { href: "/dashboard/admin/ai/keys", label: "Keys" },
  { href: "/dashboard/admin/ai/policy", label: "Policy & limits" },
  { href: "/dashboard/admin/ai/models", label: "Models" },
  { href: "/dashboard/admin/ai/prices", label: "Prices" },
  { href: "/dashboard/admin/ai/usage", label: "Usage" },
  { href: "/dashboard/admin/ai/logs", label: "Logs" },
];

/** Admin → AI. The parent admin layout already enforces requireAdmin. */
export default function AiAdminLayout({ children }: LayoutProps<"/dashboard/admin/ai">) {
  return (
    <div className="grid gap-6">
      <SubNav label="AI settings" links={LINKS} variant="pills" />
      {children}
    </div>
  );
}
