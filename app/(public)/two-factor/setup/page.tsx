import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth/auth-card";
import { getCurrentSession, isMfaPending } from "@/lib/auth/current";
import { prepareEnrollment } from "@/lib/auth/enrollment";
import { safeNext } from "@/lib/auth/schemas";
import { getSettings } from "@/lib/settings";
import { EnrollClient } from "./enroll-client";

export const metadata = { title: "Set up two-factor authentication" };

export default async function TwoFactorSetupPage({ searchParams }: PageProps<"/two-factor/setup">) {
  const params = await searchParams;
  const current = await getCurrentSession();
  if (!current) redirect("/login?next=/two-factor/setup");
  if (isMfaPending(current)) redirect("/login/two-factor");
  const next = safeNext(typeof params.next === "string" ? params.next : undefined, "/dashboard/settings/security");
  if (current.user.totpEnabled) redirect(next);

  const settings = await getSettings();
  const { secret, qrDataUrl } = await prepareEnrollment(current.user, settings.siteName);
  const required = current.user.role !== null;
  return (
    <AuthCard
      title="Set up two-factor authentication"
      description={
        required
          ? "Two-factor authentication is required for administrator accounts."
          : "Protect your account with a code from your phone in addition to your password."
      }
    >
      <EnrollClient qrDataUrl={qrDataUrl} secret={secret} next={required ? "/dashboard" : next} />
    </AuthCard>
  );
}
