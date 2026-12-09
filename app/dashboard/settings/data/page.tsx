import { eq, sql } from "drizzle-orm";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/guards";
import { isTotpEnabled } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { DeleteAccountForm, ExportZipButton } from "../settings-forms";
import { listExports } from "@/lib/account/export-zip";
import { isStorageConfigured } from "@/lib/storage";

export const metadata = { title: "Data and privacy · Settings" };

export default async function DataSettingsPage() {
  const ctx = await requireUser({ next: "/dashboard/settings/data" });
  const exports = await listExports(ctx.user.id);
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
          <CardDescription>Everything you own: account, profile, tracking, outreach, drafts, projects, CVs, statements, chats, documents, credits, payments and activity. Key values, passwords and mailbox tokens are never included.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4">
            <div>
              <a href="/dashboard/settings/data/export" className={buttonVariants({ variant: "outline" })} download>
                Download my data (JSON)
              </a>
            </div>
            {isStorageConfigured() ? (
              <div className="grid gap-2">
                <p className="text-sm text-muted-foreground">Or a ZIP with the JSON plus every uploaded file and compiled CV, built in the background and kept for 24 hours.</p>
                <ExportZipButton />
                {exports.length ? (
                  <ul className="grid gap-1 text-sm">
                    {exports.map((x) => (
                      <li key={x.id}>
                        {x.createdAt.toISOString().slice(0, 16).replace("T", " ")} UTC ·{" "}
                        {x.status === "ready" && x.storageKey && x.expiresAt && x.expiresAt > new Date() ? (
                          <a href={`/api/account/exports/${x.id}`} className="underline underline-offset-4">
                            Download ZIP
                          </a>
                        ) : x.status === "ready" ? (
                          "expired"
                        ) : (
                          x.status
                        )}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
          </div>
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
