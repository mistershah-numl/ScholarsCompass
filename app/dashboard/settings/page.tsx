import { eq, sql } from "drizzle-orm";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/guards";
import { db } from "@/lib/db";
import { oauthAccounts, users } from "@/lib/db/schema";
import { isEmailConfigured } from "@/lib/email";
import { formatDate } from "@/lib/format";
import { EmailChangeForm, NameForm } from "./settings-forms";

export const metadata = { title: "Account · Settings" };

export default async function AccountSettingsPage() {
  const ctx = await requireUser({ next: "/dashboard/settings" });
  const [[me], google] = await Promise.all([
    db
      .select({ hasPassword: sql<boolean>`${users.passwordHash} is not null`, createdAt: users.createdAt, emailVerifiedAt: users.emailVerifiedAt })
      .from(users)
      .where(eq(users.id, ctx.user.id)),
    db.select({ createdAt: oauthAccounts.createdAt }).from(oauthAccounts).where(eq(oauthAccounts.userId, ctx.user.id)),
  ]);
  const emailBlocked = !isEmailConfigured(ctx.settings.email)
    ? "Changing your email needs email delivery, which isn't configured on this site. Ask the administrator."
    : !me?.hasPassword
      ? "Your account signs in with Google only. Set a password first (Security → Forgot password) to change your email here."
      : null;

  return (
    <div className="grid gap-6">
      <h1 className="font-heading text-2xl font-semibold tracking-tight">Account</h1>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Name</h2>
          </CardTitle>
          <CardDescription>Shown to administrators and used in your documents and email drafts.</CardDescription>
        </CardHeader>
        <CardContent>
          <NameForm name={ctx.user.name} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Email</h2>
          </CardTitle>
          <CardDescription>
            Current: <strong className="text-foreground">{ctx.user.email}</strong>
            {me?.emailVerifiedAt ? ` (verified ${formatDate(me.emailVerifiedAt)})` : " (not verified)"}. A new address is used only after you
            open the link we send to it.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <EmailChangeForm disabledReason={emailBlocked} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Sign-in methods</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-1 text-sm">
          <p>Password: {me?.hasPassword ? "set (change it under Security)" : "not set"}</p>
          <p>Google: {google.length ? `connected since ${formatDate(google[0].createdAt)}` : "not connected"}</p>
          <p className="text-muted-foreground">Member since {formatDate(me?.createdAt)}.</p>
        </CardContent>
      </Card>
    </div>
  );
}
