import { desc } from "drizzle-orm";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireAdmin } from "@/lib/auth/guards";
import { db } from "@/lib/db";
import { allowlistEntries, invites } from "@/lib/db/schema";
import { formatDate } from "@/lib/format";
import { AccessForm, AllowlistForm, CreateInviteForm, FeatureFlagsForm, RemoveAllowlistButton, RevokeInviteButton } from "./access-client";

export const metadata = { title: "Access · Admin" };

function inviteStatus(i: typeof invites.$inferSelect, now: Date) {
  if (i.revokedAt) return { label: "Revoked", variant: "outline" as const };
  if (i.expiresAt && i.expiresAt <= now) return { label: "Expired", variant: "outline" as const };
  if (i.uses >= i.maxUses) return { label: "Used up", variant: "outline" as const };
  return { label: "Active", variant: "default" as const };
}

export default async function AccessAdminPage() {
  const ctx = await requireAdmin({ next: "/dashboard/admin/access" });
  const [inviteRows, allowRows] = await Promise.all([
    db.select().from(invites).orderBy(desc(invites.createdAt)).limit(100),
    db.select().from(allowlistEntries).orderBy(allowlistEntries.pattern),
  ]);
  const now = new Date();
  const s = ctx.settings;

  return (
    <div className="grid gap-6">
      <h1 className="font-heading text-2xl font-semibold tracking-tight">Access</h1>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Who can use this instance</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <AccessForm accessMode={s.accessMode} maintenanceMode={s.maintenanceMode} maintenanceMessage={s.maintenanceMessage ?? ""} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Invites</h2>
          </CardTitle>
          <CardDescription>
            Invite links let people register in invite-only mode, and admit people outside the allowlist in allowlist mode.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <CreateInviteForm />
          {inviteRows.length === 0 ? (
            <p className="text-sm text-muted-foreground">No invites have been created yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Code ends with</TableHead>
                  <TableHead>Note</TableHead>
                  <TableHead>Uses</TableHead>
                  <TableHead>Expires</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="sr-only">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {inviteRows.map((i) => {
                  const status = inviteStatus(i, now);
                  return (
                    <TableRow key={i.id}>
                      <TableCell className="font-mono text-xs">…{i.codeHint}</TableCell>
                      <TableCell>{i.note ?? <span className="text-muted-foreground">None</span>}</TableCell>
                      <TableCell>
                        {i.uses} / {i.maxUses}
                      </TableCell>
                      <TableCell>{i.expiresAt ? formatDate(i.expiresAt) : "Never"}</TableCell>
                      <TableCell>
                        <Badge variant={status.variant}>{status.label}</Badge>
                      </TableCell>
                      <TableCell className="text-right">{status.label === "Active" ? <RevokeInviteButton id={i.id} /> : null}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Allowlist</h2>
          </CardTitle>
          <CardDescription>
            Used when the access mode is Allowlist.
            {s.accessMode === "allowlist" ? " Removing an entry signs out matching users on their next request." : ""}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <AllowlistForm />
          {allowRows.length === 0 ? (
            <p className="text-sm text-muted-foreground">The allowlist is empty.</p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {allowRows.map((a) => (
                <li key={a.id} className="flex items-center justify-between px-3 py-2 text-sm">
                  <span className="font-mono">{a.pattern}</span>
                  <RemoveAllowlistButton id={a.id} pattern={a.pattern} />
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Feature flags</h2>
          </CardTitle>
          <CardDescription>Turn product areas on or off as they become available.</CardDescription>
        </CardHeader>
        <CardContent>
          <FeatureFlagsForm flags={s.featureFlags} />
        </CardContent>
      </Card>
    </div>
  );
}
