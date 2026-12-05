import { Card, CardContent } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/guards";
import { isEmailConfigured } from "@/lib/email";
import { getProfile } from "@/lib/profile";
import { REMINDER_OFFSETS } from "@/lib/profile/constants";
import { NotificationPrefsForm } from "../settings-forms";

export const metadata = { title: "Notifications · Settings" };

export default async function NotificationSettingsPage() {
  const ctx = await requireUser({ next: "/dashboard/settings/notifications" });
  const prefs = (await getProfile(ctx.user.id)).preferences;
  return (
    <div className="grid gap-6">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Notifications</h1>
        <p className="text-sm text-muted-foreground">Reminders start working when deadlines and outreach tracking are available on this site.</p>
      </div>
      <Card>
        <CardContent className="pt-6">
          <NotificationPrefsForm
            emailAvailable={isEmailConfigured(ctx.settings.email)}
            defaults={{
              reminderOffsets: prefs.reminderOffsets ?? [...REMINDER_OFFSETS].filter((d) => d !== 30),
              followUpDays: prefs.followUpDays ?? 14,
              emailNotifications: prefs.emailNotifications ?? false,
              autoRecommendations: prefs.autoRecommendations ?? false,
              autoRecommendationDailyCredits: prefs.autoRecommendationDailyCredits ?? 2,
            }}
          />
        </CardContent>
      </Card>
    </div>
  );
}
