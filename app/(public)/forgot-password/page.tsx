import Link from "next/link";
import { AuthCard } from "@/components/auth/auth-card";
import { isEmailConfigured } from "@/lib/email";
import { getSettings } from "@/lib/settings";
import { ForgotForm } from "./forgot-form";

export const metadata = { title: "Reset your password" };

export default async function ForgotPasswordPage() {
  const settings = await getSettings();
  const back = (
    <Link href="/login" className="underline underline-offset-4 hover:text-foreground">
      Back to sign in
    </Link>
  );
  if (!isEmailConfigured(settings.email)) {
    return (
      <AuthCard title="Reset your password" footer={back}>
        <p className="text-sm text-muted-foreground">
          This instance cannot send email yet, so password reset links are unavailable.
          {settings.supportEmail ? (
            <>
              {" "}
              Contact{" "}
              <a className="font-medium text-foreground underline" href={`mailto:${settings.supportEmail}`}>
                {settings.supportEmail}
              </a>{" "}
              for help.
            </>
          ) : (
            " Ask the administrator of this site for help."
          )}
        </p>
      </AuthCard>
    );
  }
  return (
    <AuthCard title="Reset your password" description="We'll email you a link to choose a new password." footer={back}>
      <ForgotForm />
    </AuthCard>
  );
}
