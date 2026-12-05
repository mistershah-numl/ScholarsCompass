import { Wrench } from "lucide-react";
import Link from "next/link";
import { AuthCard } from "@/components/auth/auth-card";
import { getSettings } from "@/lib/settings";

export const metadata = { title: "Maintenance" };

export default async function MaintenancePage() {
  const settings = await getSettings();
  return (
    <AuthCard
      title="Down for maintenance"
      footer={
        <Link href="/dashboard" className="underline underline-offset-4 hover:text-foreground">
          Try again
        </Link>
      }
    >
      <div className="flex gap-3 text-sm text-muted-foreground">
        <Wrench className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <p className="whitespace-pre-line">
          {settings.maintenanceMessage?.trim() || `${settings.siteName} is being updated. Please check back soon.`}
        </p>
      </div>
    </AuthCard>
  );
}
