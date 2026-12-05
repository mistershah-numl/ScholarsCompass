import { Card, CardContent } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/guards";
import { getProfile } from "@/lib/profile";
import { AppearanceForm } from "../settings-forms";

export const metadata = { title: "Appearance · Settings" };

export default async function AppearanceSettingsPage() {
  const ctx = await requireUser({ next: "/dashboard/settings/appearance" });
  const prefs = (await getProfile(ctx.user.id)).preferences;
  return (
    <div className="grid gap-6">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Appearance</h1>
        <p className="text-sm text-muted-foreground">Saved to your account, so it follows you to other devices.</p>
      </div>
      <Card>
        <CardContent className="pt-6">
          <AppearanceForm defaults={{ theme: prefs.theme ?? "system", sidebarCollapsed: prefs.sidebarCollapsed ?? false }} />
        </CardContent>
      </Card>
    </div>
  );
}
