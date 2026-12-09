import { Card, CardContent } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/guards";
import { isEmailConfigured } from "@/lib/email";
import { recentAutoRuns } from "@/lib/automation/recommendations";
import { getProfile } from "@/lib/profile";
import { REMINDER_OFFSETS } from "@/lib/profile/constants";
import { NotificationPrefsForm } from "../settings-forms";

export const metadata = { title: "Notifications · Settings" };

export default async function NotificationSettingsPage() {
  const ctx = await requireUser({ next: "/dashboard/settings/notifications" });
  const profile = await getProfile(ctx.user.id);
  const prefs = profile.preferences;
  const recent = await recentAutoRuns(ctx.user.id);
  return (
    <div className="grid gap-6">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Notifications</h1>
        <p className="text-sm text-muted-foreground">Reminders arrive at 08:00 in your time zone ({profile.timezone || "UTC"}; change it in your profile).</p>
      </div>
      {prefs.autoRecommendationsPaused ? (
        <p role="alert" className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
          Auto-recommendations are paused: {prefs.autoRecommendationsPaused} Save the form below with them turned on to resume.
        </p>
      ) : null}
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
              autoRecommendationKinds: prefs.autoRecommendationKinds ?? "both",
              autoRecommendationSlots: prefs.autoRecommendationSlots ?? "both",
              autoRecommendationHint: prefs.autoRecommendationHint ?? "",
            }}
          />
        </CardContent>
      </Card>
      {recent.length ? (
        <Card>
          <CardContent className="grid gap-1 pt-6 text-sm">
            <p className="font-medium">Recent automatic searches</p>
            {recent.map((r) => (
              <p key={r.id} className="text-muted-foreground">
                {r.day} {r.slot} · {r.kind ?? "—"} · {r.status === "started" ? (r.newResults === null ? "running or not counted yet" : `${r.newResults} result${r.newResults === 1 ? "" : "s"}`) : `${r.status}${r.note ? ` (${r.note})` : ""}`}
              </p>
            ))}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
