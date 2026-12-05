import { Ban } from "lucide-react";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth/auth-card";
import { getCurrentSession } from "@/lib/auth/current";
import { getSettings } from "@/lib/settings";
import { logoutAction } from "../actions";

export const metadata = { title: "Account unavailable" };

export default async function SuspendedPage() {
  const current = await getCurrentSession();
  if (!current) redirect("/login");
  if (current.user.status === "active") redirect("/dashboard");
  const settings = await getSettings();
  const banned = current.user.status === "banned";
  return (
    <AuthCard
      title={banned ? "Your account has been banned" : "Your account is suspended"}
      footer={
        <form action={logoutAction}>
          <button type="submit" className="underline underline-offset-4 hover:text-foreground">
            Sign out
          </button>
        </form>
      }
    >
      <div className="grid gap-3 text-sm">
        <div className="flex gap-3 text-muted-foreground">
          <Ban className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p>
            {banned ? "You can no longer use" : "You cannot use"} {settings.siteName} right now.
            {settings.supportEmail ? ` If you think this is a mistake, write to ${settings.supportEmail}.` : ""}
          </p>
        </div>
        {current.user.statusReason ? (
          <div className="rounded-lg border bg-muted/40 p-3">
            <p className="text-xs font-medium text-muted-foreground">Reason given by the administrator</p>
            <p className="mt-1 whitespace-pre-line">{current.user.statusReason}</p>
          </div>
        ) : null}
      </div>
    </AuthCard>
  );
}
