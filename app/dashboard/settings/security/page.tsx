import { eq } from "drizzle-orm";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/guards";
import { remainingRecoveryCodes } from "@/lib/auth/service";
import { listUserSessions } from "@/lib/auth/sessions";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { describeUserAgent, formatDateTime } from "@/lib/format";
import { ChangePasswordForm, RevokeOthersButton, RevokeSessionButton, TwoFactorControls } from "./security-client";

export const metadata = { title: "Security" };

export default async function SecurityPage() {
  const ctx = await requireUser({ next: "/dashboard/settings/security" });
  const [userRow] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, ctx.user.id));
  const sessionList = await listUserSessions(ctx.user.id);
  const remaining = ctx.user.totpEnabled ? await remainingRecoveryCodes(ctx.user.id) : 0;

  return (
    <div className="grid gap-6">
      <h1 className="font-heading text-2xl font-semibold tracking-tight">Security</h1>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Password</h2>
          </CardTitle>
          <CardDescription>
            {userRow?.hash ? "Changing your password signs out your other sessions." : "You sign in with Google. You can also set a password."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ChangePasswordForm hasPassword={Boolean(userRow?.hash)} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2 className="flex items-center gap-2">
              Two-factor authentication
              {ctx.user.totpEnabled ? <Badge>On</Badge> : <Badge variant="outline">Off</Badge>}
            </h2>
          </CardTitle>
          <CardDescription>
            {ctx.user.totpEnabled
              ? `You have ${remaining} unused recovery code${remaining === 1 ? "" : "s"}.${ctx.isAdmin ? " Required for administrators." : ""}`
              : "Add a code from your phone to every sign-in."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {ctx.user.totpEnabled ? (
            <TwoFactorControls canDisable={!ctx.isAdmin} />
          ) : (
            <Link href="/two-factor/setup" className={buttonVariants()}>
              Turn on two-factor
            </Link>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Active sessions</h2>
          </CardTitle>
          <CardDescription>Devices currently signed in to your account.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Device</TableHead>
                <TableHead>IP address</TableHead>
                <TableHead>Signed in</TableHead>
                <TableHead>Last active</TableHead>
                <TableHead className="sr-only">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sessionList.map((s) => (
                <TableRow key={s.id}>
                  <TableCell>
                    {describeUserAgent(s.userAgent)}
                    {s.id === ctx.session.id ? (
                      <Badge variant="secondary" className="ml-2">
                        This device
                      </Badge>
                    ) : null}
                  </TableCell>
                  <TableCell className="font-mono text-xs">{s.ip ?? "Unknown"}</TableCell>
                  <TableCell>{formatDateTime(s.createdAt)}</TableCell>
                  <TableCell>{formatDateTime(s.lastSeenAt)}</TableCell>
                  <TableCell className="text-right">{s.id === ctx.session.id ? null : <RevokeSessionButton id={s.id} />}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {sessionList.length > 1 ? <RevokeOthersButton /> : null}
        </CardContent>
      </Card>
    </div>
  );
}
