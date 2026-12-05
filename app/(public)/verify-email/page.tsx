import { AuthCard } from "@/components/auth/auth-card";
import { ConfirmEmailForm } from "./confirm-form";

export const metadata = { title: "Confirm your new email" };

/** The change is applied by a POST (button), never by merely opening the link, so mail scanners can't trigger it. */
export default async function VerifyEmailPage({ searchParams }: PageProps<"/verify-email">) {
  const params = await searchParams;
  const token = typeof params.token === "string" ? params.token : "";
  return (
    <AuthCard title="Confirm your new email" description="Your account will use this address from now on.">
      {token ? <ConfirmEmailForm token={token} /> : <p className="text-sm text-muted-foreground">This confirmation link is incomplete.</p>}
    </AuthCard>
  );
}
