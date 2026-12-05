import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth/auth-card";
import { SecondFactorForm } from "@/components/auth/second-factor-form";
import { getCurrentSession, isMfaPending } from "@/lib/auth/current";
import { safeNext } from "@/lib/auth/schemas";
import { freshMfaAction } from "../../actions";

export const metadata = { title: "Confirm it's you" };

/** Re-confirm the second factor before a sensitive action (BP §8.4). */
export default async function FreshMfaPage({ searchParams }: PageProps<"/two-factor/verify">) {
  const params = await searchParams;
  const next = safeNext(typeof params.next === "string" ? params.next : undefined);
  const current = await getCurrentSession();
  if (!current) redirect(`/login?next=${encodeURIComponent(next)}`);
  if (isMfaPending(current)) redirect("/login/two-factor");
  if (!current.user.totpEnabled) redirect(`/two-factor/setup?next=${encodeURIComponent(next)}`);
  return (
    <AuthCard title="Confirm it's you" description="This action needs a fresh two-factor code. It stays valid for 10 minutes.">
      <SecondFactorForm action={freshMfaAction} next={next} submitLabel="Confirm" />
    </AuthCard>
  );
}
