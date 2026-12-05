import Link from "next/link";
import { redirect } from "next/navigation";
import { SiteBrand } from "@/components/site-brand";
import { AboutForm, EducationForm, ExperienceForm, GoalsForm } from "@/components/profile/profile-forms";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/guards";
import { isEmailConfigured } from "@/lib/email";
import { getProfile } from "@/lib/profile";
import { ONBOARDING_STEPS } from "@/lib/profile/constants";
import { profileFormDefaults } from "@/lib/profile/form-defaults";
import { saveAboutAction, saveEducationAction, saveExperienceAction, saveGoalsAction } from "../dashboard/profile/actions";

export const metadata = { title: "Set up your profile" };

const DESCRIPTIONS: Record<number, string> = {
  1: "The basics we need to check eligibility and handle deadlines in your time zone.",
  2: "Your degrees and test scores. Programs and scholarships are matched against these.",
  3: "What you want next. Discovery and recommendations use these as their starting point.",
  4: "Skills and interests help match you with professors. You can add experience and publications later in your profile.",
};

export default async function OnboardingPage({ searchParams }: PageProps<"/onboarding">) {
  const ctx = await requireUser({ next: "/onboarding" });
  const profile = await getProfile(ctx.user.id);
  const sp = await searchParams;
  const requested = Array.isArray(sp.step) ? sp.step[0] : sp.step;
  const reached = Math.min(profile.onboardingStep, 4);

  // Finished: summary screen (also when someone opens /onboarding afterwards).
  if (requested === "done" || (!requested && profile.onboardedAt)) {
    if (!profile.onboardedAt) redirect(`/onboarding?step=${reached}`);
    return (
      <Shell ctx={ctx} step={5}>
        <Card>
          <CardHeader>
            <CardTitle>
              <h1 className="font-heading text-xl font-semibold">Your profile is ready</h1>
            </CardTitle>
            <CardDescription>You can change any of it in your profile at any time.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Link href="/dashboard" className={buttonVariants()}>
              Go to dashboard
            </Link>
            <Link href="/dashboard/profile" className={buttonVariants({ variant: "outline" })}>
              Review my profile
            </Link>
          </CardContent>
        </Card>
      </Shell>
    );
  }

  const asked = Number.parseInt(requested ?? "", 10);
  // Only steps already reached can be opened; otherwise resume where the user left off.
  const step = asked >= 1 && asked <= reached ? asked : reached;
  if (requested && String(step) !== requested) redirect(`/onboarding?step=${step}`);

  const defaults = profileFormDefaults(profile, { timezone: "UTC", currency: ctx.settings.defaultCurrency });
  const title = ONBOARDING_STEPS[step - 1].title;
  return (
    <Shell ctx={ctx} step={step}>
      <Card>
        <CardHeader>
          <CardTitle>
            <h1 className="font-heading text-xl font-semibold">{title}</h1>
          </CardTitle>
          <CardDescription>{DESCRIPTIONS[step]}</CardDescription>
        </CardHeader>
        <CardContent>
          {step === 1 ? <AboutForm defaults={defaults.about} mode="onboarding" action={saveAboutAction} detectTimezone={!profile.timezone} /> : null}
          {step === 2 ? <EducationForm defaults={defaults.education} mode="onboarding" action={saveEducationAction} /> : null}
          {step === 3 ? <GoalsForm defaults={defaults.goals} mode="onboarding" action={saveGoalsAction} /> : null}
          {step === 4 ? (
            <ExperienceForm defaults={defaults.experience} mode="onboarding" action={saveExperienceAction} emailAvailable={isEmailConfigured(ctx.settings.email)} />
          ) : null}
        </CardContent>
      </Card>
    </Shell>
  );
}

function Shell({ ctx, step, children }: { ctx: Awaited<ReturnType<typeof requireUser>>; step: number; children: React.ReactNode }) {
  return (
    <div className="min-h-svh bg-muted/30">
      <header className="border-b bg-background">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-between px-4">
          <SiteBrand settings={ctx.settings} href="/dashboard" />
          <Link href="/dashboard" className="text-sm text-muted-foreground hover:text-foreground">
            Finish later
          </Link>
        </div>
      </header>
      <main className="mx-auto grid max-w-3xl gap-6 px-4 py-8">
        <ol className="grid grid-cols-4 gap-2" aria-label="Onboarding progress">
          {ONBOARDING_STEPS.map((s) => (
            <li key={s.step} aria-current={s.step === step ? "step" : undefined} className="grid gap-1.5">
              <span className={`h-1.5 rounded-full ${s.step <= step ? "bg-primary" : "bg-muted"}`} aria-hidden="true" />
              <span className={`text-xs ${s.step === step ? "font-semibold text-foreground" : "text-muted-foreground"}`}>
                {s.step}. {s.title}
              </span>
            </li>
          ))}
        </ol>
        {children}
      </main>
    </div>
  );
}
