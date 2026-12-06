import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/guards";
import { getProfile, profileCompleteness } from "@/lib/profile";
import { DEGREE_TYPE_LABELS, FUNDING_LABELS, type DegreeType, type FundingRequirement } from "@/lib/profile/constants";
import { countryName } from "@/lib/profile/reference";
import { listDeadlines } from "@/lib/deadlines";
import { pipelineCounts } from "@/lib/opportunities";
import { BOARD_COLUMNS, BOARD_COLUMN_LABELS } from "@/lib/opportunities/constants";
import { countdownLabel, daysUntil } from "@/lib/opportunities/dates";
import { followUpsDue, outreachCounts } from "@/lib/professors";
import { OUTREACH_TABS, OUTREACH_TAB_LABELS } from "@/lib/professors/constants";

export const metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const ctx = await requireUser({ next: "/dashboard" });
  const profile = await getProfile(ctx.user.id);
  const firstName = profile.preferredName || ctx.user.name.split(" ")[0];
  const completeness = profileCompleteness(profile);
  const now = new Date();
  const [deadlines, pipeline, outreach, dueFollowUps] = await Promise.all([
    listDeadlines(ctx.user.id, { since: now }),
    pipelineCounts(ctx.user.id),
    outreachCounts(ctx.user.id, now),
    followUpsDue(ctx.user.id, now),
  ]);
  const contacts = OUTREACH_TABS.reduce((a, t) => a + outreach[t], 0);
  const upcoming = deadlines.filter((d) => !d.snoozedUntil || d.snoozedUntil <= now).slice(0, 5);
  const tracked = Object.values(pipeline).reduce((a, b) => a + b, 0);

  return (
    <div className="grid gap-6">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Welcome, {firstName}</h1>
        <p className="text-muted-foreground">{profile.onboardedAt ? "Here is where things stand." : "Let's set up your profile first."}</p>
      </div>

      {!profile.onboardedAt ? (
        <Card className="border-primary/40">
          <CardHeader>
            <CardTitle>
              <h2>Set up your profile</h2>
            </CardTitle>
            <CardDescription>
              Four short steps: about you, education, goals, and skills. Recommendations and matching use them. You are on step{" "}
              {Math.min(profile.onboardingStep, 4)} of 4.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Link href="/onboarding" className={buttonVariants()}>
              {profile.onboardingStep > 1 ? "Continue setup" : "Start setup"}
            </Link>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Your goals</h2>
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-2 text-sm">
              <p>
                <span className="text-muted-foreground">Looking for: </span>
                {profile.degreeTypes.map((d) => DEGREE_TYPE_LABELS[d as DegreeType] ?? d).join(", ")}
              </p>
              <p>
                <span className="text-muted-foreground">In: </span>
                {profile.targetCountries.map(countryName).join(", ")}
              </p>
              <p>
                <span className="text-muted-foreground">Topics: </span>
                {profile.topics.join(", ")}
              </p>
              {profile.fundingRequirement ? (
                <p>
                  <span className="text-muted-foreground">Funding: </span>
                  {FUNDING_LABELS[profile.fundingRequirement as FundingRequirement]}
                </p>
              ) : null}
              <Link href="/dashboard/profile#goals" className="mt-1 text-sm font-medium underline underline-offset-4">
                Edit goals
              </Link>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Profile strength: {completeness.percent}%</h2>
              </CardTitle>
              <CardDescription>A fuller profile gives better matches and stronger drafts.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-2 text-sm">
              {completeness.missing.length ? (
                <>
                  <p className="text-muted-foreground">Worth adding next:</p>
                  <ul className="list-disc pl-5">
                    {completeness.missing.slice(0, 3).map((m) => (
                      <li key={m}>{m}</li>
                    ))}
                  </ul>
                  <Link href="/dashboard/profile" className="mt-1 font-medium underline underline-offset-4">
                    Improve my profile
                  </Link>
                </>
              ) : (
                <p>Your profile is complete.</p>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Next deadlines</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            {upcoming.length ? (
              <ul className="grid gap-2">
                {upcoming.map((d) => (
                  <li key={d.key} className="flex justify-between gap-3">
                    {d.href ? (
                      <Link href={d.href} className="min-w-0 truncate underline-offset-4 hover:underline">
                        {d.title}
                      </Link>
                    ) : (
                      <span className="min-w-0 truncate">{d.title}</span>
                    )}
                    <span className={daysUntil(d.dueAt, now) < 7 ? "shrink-0 font-medium text-destructive" : "shrink-0 text-muted-foreground"}>{countdownLabel(d.dueAt, now)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">No upcoming deadlines. They appear when you save opportunities with dates or add your own.</p>
            )}
            <Link href="/dashboard/deadlines" className="mt-1 font-medium underline underline-offset-4">
              All deadlines
            </Link>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Applications</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            {tracked ? (
              <dl className="grid grid-cols-3 gap-2">
                {BOARD_COLUMNS.map((c) => (
                  <div key={c} className="rounded-lg border p-2">
                    <dt className="text-xs text-muted-foreground">{BOARD_COLUMN_LABELS[c]}</dt>
                    <dd className="text-lg font-semibold">{pipeline[c] ?? 0}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="text-muted-foreground">Nothing tracked yet. Run discovery or add an opportunity by hand.</p>
            )}
            <div className="mt-1 flex gap-4">
              <Link href="/dashboard/opportunities" className="font-medium underline underline-offset-4">
                Find opportunities
              </Link>
              {tracked ? (
                <Link href="/dashboard/applications" className="font-medium underline underline-offset-4">
                  Open the board
                </Link>
              ) : null}
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Professors</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            {contacts ? (
              <dl className="grid grid-cols-4 gap-2">
                {OUTREACH_TABS.map((t) => (
                  <div key={t} className="rounded-lg border p-2">
                    <dt className="text-xs text-muted-foreground">{OUTREACH_TAB_LABELS[t]}</dt>
                    <dd className="text-lg font-semibold">{outreach[t]}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="text-muted-foreground">No professors saved yet. Search for supervisors who match your research, or add one by hand.</p>
            )}
            <Link href="/dashboard/professors" className="mt-1 font-medium underline underline-offset-4">
              {contacts ? "Open outreach" : "Find professors"}
            </Link>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Follow-ups due</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            {dueFollowUps.length ? (
              <ul className="grid gap-2">
                {dueFollowUps.map((f) => (
                  <li key={f.outreachId} className="flex justify-between gap-3">
                    <Link href={`/dashboard/professors/${f.professorId}?view=outreach`} className="min-w-0 truncate underline-offset-4 hover:underline">
                      {f.name}
                    </Link>
                    <span className="shrink-0 text-muted-foreground">{f.university}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">Nothing due. When you mark an email as sent, a follow-up date is set and shows here when it arrives.</p>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Coming later</h2>
          </CardTitle>
          <CardDescription>
            CV tailoring, documents and the AI coach aren&apos;t available on this site yet. They will show up in the sidebar as they are turned on.
          </CardDescription>
        </CardHeader>
        {!ctx.user.totpEnabled ? (
          <CardContent className="text-sm">
            Protect your account:{" "}
            <Link href="/two-factor/setup" className="font-medium underline underline-offset-4">
              turn on two-factor authentication
            </Link>
            .
          </CardContent>
        ) : null}
      </Card>
    </div>
  );
}
