import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/guards";
import { getProfile, profileCompleteness } from "@/lib/profile";
import { DEGREE_TYPE_LABELS, FUNDING_LABELS, type DegreeType, type FundingRequirement } from "@/lib/profile/constants";
import { countryName } from "@/lib/profile/reference";

export const metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const ctx = await requireUser({ next: "/dashboard" });
  const profile = await getProfile(ctx.user.id);
  const firstName = profile.preferredName || ctx.user.name.split(" ")[0];
  const completeness = profileCompleteness(profile);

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

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Opportunities, professors and deadlines</h2>
          </CardTitle>
          <CardDescription>
            Discovery, application tracking, professor outreach and CV tailoring aren&apos;t available on this site yet. They will show up here and in
            the sidebar as they are turned on. Nothing has been pre-filled for you.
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
