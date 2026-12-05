import { eq, sql } from "drizzle-orm";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/guards";
import { isTotpEnabled } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { DeleteAccountForm } from "../settings-forms";

export const metadata = { title: "Data and privacy · Settings" };

export default async function DataSettingsPage() {
  const ctx = await requireUser({ next: "/dashboard/settings/data" });
  const [[me], totp] = await Promise.all([
    db.select({ hasPassword: sql<boolean>`${users.passwordHash} is not null` }).from(users).where(eq(users.id, ctx.user.id)),
    isTotpEnabled(ctx.user.id),
  ]);
  return (
    <div className="grid gap-6">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Data and privacy</h1>
        <p className="text-sm text-muted-foreground">
          Read the{" "}
          <Link href="/privacy" className="underline underline-offset-4">
            privacy policy
          </Link>{" "}
          and{" "}
          <Link href="/terms" className="underline underline-offset-4">
            terms
          </Link>
          .
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Export my data</h2>
          </CardTitle>
          <CardDescription>A JSON file with your account, profile, key metadata, AI usage, notifications and activity. Key values and passwords are never included.</CardDescription>
        </CardHeader>
        <CardContent>
          <a href="/dashboard/settings/data/export" className={buttonVariants({ variant: "outline" })} download>
            Download my data
          </a>
        </CardContent>
      </Card>
      <Card className="border-destructive/40">
        <CardHeader>
          <CardTitle>
            <h2>Delete my account</h2>
          </CardTitle>
          <CardDescription>
            Permanently deletes your profile, keys, files and history. This cannot be undone. Security and payment records are kept without
            your personal data where the law requires it.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {ctx.isOwner ? (
            <p className="text-sm text-muted-foreground">You own this site, so your account can&apos;t be deleted here.</p>
          ) : (
            <DeleteAccountForm hasPassword={Boolean(me?.hasPassword)} hasTotp={totp} />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
