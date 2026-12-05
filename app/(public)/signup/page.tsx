import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth/auth-card";
import { getCurrentSession } from "@/lib/auth/current";
import { lookupInvite } from "@/lib/auth/service";
import { getSettings, isSetupComplete } from "@/lib/settings";
import { isTurnstileEnabled } from "@/lib/turnstile";
import { SignupForm } from "./signup-form";

export const metadata = { title: "Create an account" };

export default async function SignupPage({ searchParams }: PageProps<"/signup">) {
  const params = await searchParams;
  if (await getCurrentSession()) redirect("/dashboard");
  const settings = await getSettings();
  if (!isSetupComplete(settings)) redirect("/setup");
  const invite = typeof params.invite === "string" ? params.invite : undefined;
  const inviteStatus = invite ? await lookupInvite(invite) : null;
  const footer = (
    <p>
      Already have an account?{" "}
      <Link href="/login" className="font-medium text-foreground underline underline-offset-4">
        Sign in
      </Link>
    </p>
  );

  let closedReason: string | null = null;
  if (settings.accessMode === "private") closedReason = "This instance is private, so registration is closed.";
  else if (settings.accessMode === "invite_only" && !invite)
    closedReason = "Registration is by invitation only. Open the invite link you received to create an account.";
  if (inviteStatus && !inviteStatus.valid && settings.accessMode === "invite_only")
    closedReason = "This invite link is invalid, has expired, or has already been used. Ask for a new one.";

  if (closedReason) {
    return (
      <AuthCard title="Registration closed" footer={footer}>
        <p className="text-sm text-muted-foreground">{closedReason}</p>
      </AuthCard>
    );
  }

  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <AuthCard
      title={`Join ${settings.siteName}`}
      description={
        settings.accessMode === "allowlist" && !inviteStatus?.valid
          ? "Registration is limited to approved email addresses or domains."
          : undefined
      }
      footer={footer}
    >
      <SignupForm
        invite={invite}
        nonce={nonce}
        turnstileSiteKey={isTurnstileEnabled(settings) ? settings.turnstileSiteKey! : undefined}
      />
    </AuthCard>
  );
}
