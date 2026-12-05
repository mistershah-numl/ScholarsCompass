import { Compass } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { buttonVariants } from "@/components/ui/button";
import { getCurrentSession } from "@/lib/auth/current";
import { getSettings, isSetupComplete } from "@/lib/settings";

export default async function Home() {
  const settings = await getSettings();
  if (!isSetupComplete(settings)) redirect("/setup");
  if (await getCurrentSession()) redirect("/dashboard");
  const canRegister = settings.accessMode !== "private";
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-6 px-6 py-24 text-center">
      {settings.logoKey ? (
        // eslint-disable-next-line @next/next/no-img-element -- served by our own route
        <img src={`/api/site/logo?v=${settings.version}`} alt="" className="size-14 rounded-2xl object-contain" />
      ) : (
        <span className="flex size-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground">
          <Compass className="size-7" aria-hidden="true" />
        </span>
      )}
      <h1 className="font-heading text-3xl font-semibold tracking-tight sm:text-4xl">{settings.siteName}</h1>
      <p className="text-balance text-muted-foreground">
        Find graduate programs, scholarships and supervisors that fit you, keep track of every application and email,
        and tailor your CV for each one.
      </p>
      <div className="flex gap-3">
        <Link href="/login" className={buttonVariants({ size: "lg" })}>
          Sign in
        </Link>
        {canRegister ? (
          <Link href="/signup" className={buttonVariants({ size: "lg", variant: "outline" })}>
            Create an account
          </Link>
        ) : null}
      </div>
      {!canRegister ? <p className="text-sm text-muted-foreground">This instance is private.</p> : null}
    </main>
  );
}
