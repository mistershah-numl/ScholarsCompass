import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth/auth-card";
import { SecondFactorForm } from "@/components/auth/second-factor-form";
import { getCurrentSession, isMfaPending } from "@/lib/auth/current";
import { safeNext } from "@/lib/auth/schemas";
import { logoutAction, verifyLoginMfaAction } from "../../actions";

export const metadata = { title: "Two-factor verification" };

export default async function TwoFactorLoginPage({ searchParams }: PageProps<"/login/two-factor">) {
  const params = await searchParams;
  const current = await getCurrentSession();
  if (!current) redirect("/login");
  const next = safeNext(typeof params.next === "string" ? params.next : undefined);
  if (!isMfaPending(current)) redirect(next);
  return (
    <AuthCard
      title="Two-factor verification"
      description={`Signed in as ${current.user.email}. Confirm it's you.`}
      footer={
        <form action={logoutAction}>
          <button type="submit" className="underline underline-offset-4 hover:text-foreground">
            Use a different account
          </button>
        </form>
      }
    >
      <SecondFactorForm action={verifyLoginMfaAction} next={next} />
    </AuthCard>
  );
}
