import Link from "next/link";
import { AuthCard } from "@/components/auth/auth-card";
import { ResetForm } from "./reset-form";

export const metadata = { title: "Choose a new password" };

export default async function ResetPasswordPage({ searchParams }: PageProps<"/reset-password">) {
  const params = await searchParams;
  const token = typeof params.token === "string" ? params.token : "";
  return (
    <AuthCard
      title="Choose a new password"
      description="All your other sessions will be signed out."
      footer={
        <Link href="/forgot-password" className="underline underline-offset-4 hover:text-foreground">
          Request a new link
        </Link>
      }
    >
      {token ? <ResetForm token={token} /> : <p className="text-sm text-muted-foreground">This reset link is incomplete.</p>}
    </AuthCard>
  );
}
