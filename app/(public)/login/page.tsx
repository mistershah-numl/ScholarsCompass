import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth/auth-card";
import { buttonVariants } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { getCurrentSession, isMfaPending } from "@/lib/auth/current";
import { safeNext } from "@/lib/auth/schemas";
import { isGoogleSignInEnabled } from "@/lib/auth/google";
import { getSettings, isSetupComplete } from "@/lib/settings";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in" };

const ERRORS: Record<string, string> = {
  google: "Google sign-in could not be completed. Please try again.",
  google_unverified: "Your Google account email is not verified, so it cannot be used here.",
  google_closed: "No account exists for that Google email, and registration is not open to it.",
  google_access: "Your account cannot sign in on this instance right now.",
};

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const params = await searchParams;
  const next = typeof params.next === "string" ? safeNext(params.next) : undefined;
  const current = await getCurrentSession();
  if (current) redirect(isMfaPending(current) ? "/login/two-factor" : (next ?? "/dashboard"));

  const settings = await getSettings();
  const setupDone = isSetupComplete(settings);
  const error = typeof params.error === "string" ? ERRORS[params.error] : undefined;
  const notice =
    params.reset === "1"
      ? "Your password was changed. Sign in with the new one."
      : params.deleted === "1"
        ? "Your account and its data were deleted."
        : params.email === "changed"
          ? "Your email was changed. Sign in with the new address."
          : undefined;
  const signupOpen = setupDone && settings.accessMode !== "private";

  return (
    <AuthCard
      title={`Sign in to ${settings.siteName}`}
      description={setupDone ? undefined : "Setup is in progress. Sign in as the owner to finish it."}
      footer={
        signupOpen ? (
          <p>
            New here?{" "}
            <Link href="/signup" className="font-medium text-foreground underline underline-offset-4">
              Create an account
            </Link>
          </p>
        ) : null
      }
    >
      <div className="grid gap-4">
        {error ? <p role="alert" className="text-sm font-medium text-destructive">{error}</p> : null}
        <LoginForm next={next} notice={notice} />
        {setupDone && isGoogleSignInEnabled(settings) ? (
          <>
            <Separator />
            <a
              href={`/api/auth/google${next ? `?next=${encodeURIComponent(next)}` : ""}`}
              className={buttonVariants({ variant: "outline", className: "w-full" })}
            >
              Continue with Google
            </a>
          </>
        ) : null}
      </div>
    </AuthCard>
  );
}
