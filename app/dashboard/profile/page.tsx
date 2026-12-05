import Link from "next/link";
import { AboutForm, BackgroundForm, EducationForm, ExperienceForm, GoalsForm } from "@/components/profile/profile-forms";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/guards";
import { isEmailConfigured } from "@/lib/email";
import { getProfile, profileCompleteness } from "@/lib/profile";
import { profileFormDefaults } from "@/lib/profile/form-defaults";
import { saveAboutAction, saveBackgroundAction, saveEducationAction, saveExperienceAction, saveGoalsAction } from "./actions";

export const metadata = { title: "Profile" };

const SECTIONS = [
  { id: "about", title: "About you" },
  { id: "education", title: "Education and tests" },
  { id: "goals", title: "Goals" },
  { id: "skills", title: "Skills, interests and links" },
  { id: "background", title: "Experience, publications and awards" },
];

function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: React.ReactNode }) {
  return (
    <Card id={id} className="scroll-mt-20">
      <CardHeader>
        <CardTitle>
          <h2>{title}</h2>
        </CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

export default async function ProfilePage() {
  const ctx = await requireUser({ next: "/dashboard/profile" });
  const profile = await getProfile(ctx.user.id);
  const defaults = profileFormDefaults(profile, { timezone: "UTC", currency: ctx.settings.defaultCurrency });
  const completeness = profileCompleteness(profile);

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_15rem] lg:items-start">
      <div className="grid gap-6">
        <div>
          <h1 className="font-heading text-2xl font-semibold tracking-tight">Profile</h1>
          <p className="text-sm text-muted-foreground">Everything here stays private to you and the administrators of this site.</p>
        </div>
        {!profile.onboardedAt ? (
          <p role="status" className="rounded-lg border border-primary/40 bg-primary/5 p-3 text-sm">
            You haven&apos;t finished onboarding.{" "}
            <Link href="/onboarding" className="font-medium underline underline-offset-4">
              Continue where you left off
            </Link>
            .
          </p>
        ) : null}
        <Section id="about" title="About you">
          <AboutForm defaults={defaults.about} mode="profile" action={saveAboutAction} detectTimezone={!profile.timezone} />
        </Section>
        <Section id="education" title="Education and tests">
          <EducationForm defaults={defaults.education} mode="profile" action={saveEducationAction} />
        </Section>
        <Section id="goals" title="Goals">
          <GoalsForm defaults={defaults.goals} mode="profile" action={saveGoalsAction} />
        </Section>
        <Section id="skills" title="Skills, interests and links">
          <ExperienceForm defaults={defaults.experience} mode="profile" action={saveExperienceAction} emailAvailable={isEmailConfigured(ctx.settings.email)} />
        </Section>
        <Section id="background" title="Experience, publications and awards" description="Used for CV tailoring and email drafts. Nothing is ever added without you.">
          <BackgroundForm defaults={defaults.background} action={saveBackgroundAction} />
        </Section>
      </div>
      <aside className="grid gap-4 lg:sticky lg:top-6">
        <Card>
          <CardHeader>
            <CardTitle>
              <h2 className="text-sm">Profile strength</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            <div className="flex items-center gap-3">
              <div
                className="h-2 flex-1 overflow-hidden rounded-full bg-muted"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={completeness.percent}
                aria-label="Profile strength"
              >
                <div className="h-full bg-primary" style={{ width: `${completeness.percent}%` }} />
              </div>
              <span className="text-sm font-medium tabular-nums">{completeness.percent}%</span>
            </div>
            {completeness.missing.length ? (
              <div className="text-xs text-muted-foreground">
                <p className="mb-1">To improve matching, add:</p>
                <ul className="list-disc pl-4">
                  {completeness.missing.slice(0, 4).map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">Your profile is complete.</p>
            )}
          </CardContent>
        </Card>
        <nav aria-label="Profile sections" className="hidden lg:grid gap-1 text-sm">
          {SECTIONS.map((s) => (
            <a key={s.id} href={`#${s.id}`} className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-start" })}>
              {s.title}
            </a>
          ))}
        </nav>
      </aside>
    </div>
  );
}
