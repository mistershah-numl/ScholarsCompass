import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { featureAllowed, featureOffMessage } from "@/lib/access/features";
import { requireUser } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/format";
import { listConnections } from "@/lib/mailbox";
import { MAIL_PROVIDERS, MAIL_PROVIDER_LABELS, type MailScanSettings } from "@/lib/mailbox/constants";
import { providerConfigured } from "@/lib/mailbox/oauth";
import { ConnectPanel, ConnectionActions, ScanSettingsForm, SyncPoller } from "./mailboxes-client";

export const metadata = { title: "Connected mailboxes · Settings" };

const ERRORS: Record<string, string> = {
  disabled: "Mailbox import is turned off on this site.",
  not_configured: "This provider is not set up by the site administrator.",
  disclosure: "Read the disclosure and tick the box before connecting.",
  disclosure_changed: "Who can see imported mail changed while you were connecting. Read the disclosure again and reconnect.",
  denied: "Access was not granted. Nothing was imported.",
  state: "The sign-in expired or did not match. Try again.",
  scope: "Read access to mail was not granted. Tick the mail permission when asked.",
  exchange: "The provider did not complete the connection. Try again.",
};

function progressText(p: Record<string, unknown>): string {
  switch (p.stage) {
    case "queued":
      return "Waiting to start…";
    case "list":
      return `Listing sent mail: ${Number(p.threads ?? 0)} threads so far…`;
    case "threads":
      return `Reading threads: ${Number(p.read ?? 0)} of ${Number(p.threads ?? 0)} (${Number(p.found ?? 0)} outreach emails found)…`;
    case "link":
      return `Matching with professors: ${Number(p.linked ?? 0)} of ${Number(p.found ?? 0)}…`;
    case "done":
      return `Last sync found ${Number(p.found ?? 0)} outreach thread${p.found === 1 ? "" : "s"}${Number(p.suggestions ?? 0) ? ` and ${Number(p.suggestions)} status suggestion${p.suggestions === 1 ? "" : "s"}` : ""}.`;
    default:
      return "";
  }
}

export default async function MailboxesPage({ searchParams }: PageProps<"/dashboard/settings/mailboxes">) {
  const ctx = await requireUser({ next: "/dashboard/settings/mailboxes" });
  const sp = await searchParams;
  const error = typeof sp.error === "string" ? (ERRORS[sp.error] ?? "Something went wrong. Try again.") : null;
  const allowed = featureAllowed(ctx.settings.featureFlags, "mailbox_import", ctx.isAdmin);
  const connections = await listConnections(ctx.user.id);
  const syncing = connections.some((c) => c.syncStatus !== "idle");
  return (
    <div className="grid gap-6">
      <SyncPoller active={syncing} />
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Connected mailboxes</h1>
        <p className="text-sm text-muted-foreground">
          Import the outreach emails you already sent, so replies, bounces and follow-ups are tracked for you. Review them under{" "}
          <Link href="/dashboard/professors/mailbox" className="underline underline-offset-4">
            Professors → Mailbox
          </Link>
          .
        </p>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {typeof sp.connected === "string" ? <p role="status" className="text-sm">Mailbox connected. The first sync has started.</p> : null}

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Connect a mailbox</h2>
          </CardTitle>
          <CardDescription>Optional. Read-only access; you can disconnect at any time.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          {!allowed ? (
            <p className="text-sm text-muted-foreground">{featureOffMessage(ctx.settings.featureFlags, "mailbox_import")}</p>
          ) : (
            <>
              <div className="grid gap-2 rounded-lg border bg-muted/40 p-4 text-sm" id="mailbox-disclosure">
                <p className="font-medium">What happens when you connect</p>
                <ul className="list-disc space-y-1 pl-5">
                  <li>
                    Scholar Compass asks for <strong>read-only</strong> access (Gmail: <code>gmail.readonly</code>; Outlook: <code>Mail.Read</code>). It never sends, deletes,
                    moves or marks mail.
                  </li>
                  <li>
                    It reads your <strong>sent mail</strong> since the date you choose, keeps only emails to university addresses that match your keywords, and the replies in
                    those threads. Everything else is skipped and not stored.
                  </li>
                  <li>
                    For each match it stores the recipient, subject, the body without signatures, dates, and what the replies say. Access tokens are encrypted.
                  </li>
                  <li>If you use AI, the text of replies is sent to your AI provider to suggest a status. You confirm every status change.</li>
                  <li>
                    {ctx.settings.adminMailVisibility ? (
                      <strong>On this site, administrators can view imported mail</strong>
                    ) : (
                      <>Imported mail is private to you; administrators cannot view it</>
                    )}
                    . You can delete it here with one click.
                  </li>
                </ul>
              </div>
              <ConnectPanel providers={MAIL_PROVIDERS.map((p) => ({ provider: p, configured: providerConfigured(ctx.settings, p) }))} />
            </>
          )}
        </CardContent>
      </Card>

      {connections.length === 0 ? (
        <p className="text-sm text-muted-foreground">No mailbox is connected. Nothing is imported until you connect one.</p>
      ) : (
        connections.map((c) => (
          <Card key={c.id}>
            <CardHeader>
              <CardTitle>
                <h2 className="flex flex-wrap items-center gap-2">
                  {c.label}
                  <Badge variant={c.status === "active" ? "secondary" : c.status === "error" ? "destructive" : "outline"}>
                    {c.status === "active" ? "Connected" : c.status === "error" ? "Needs reconnecting" : "Disconnected"}
                  </Badge>
                </h2>
              </CardTitle>
              <CardDescription>
                {MAIL_PROVIDER_LABELS[c.provider]} · {c.accountEmail} · Last sync: {c.lastSyncedAt ? formatDateTime(c.lastSyncedAt) : "never"}
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4">
              {c.syncStatus !== "idle" ? (
                <p role="status" className="text-sm">
                  {progressText(c.syncProgress)}
                </p>
              ) : c.syncProgress.stage === "done" ? (
                <p className="text-sm text-muted-foreground">{progressText(c.syncProgress)}</p>
              ) : null}
              {c.lastError ? (
                <p role="alert" className="text-sm text-destructive">
                  {c.lastError}
                  {c.status === "error" && allowed ? (
                    <>
                      {" "}
                      <a href={`/api/mailbox/connect/${c.provider}?ack=1`} className="underline underline-offset-4">
                        Reconnect
                      </a>
                    </>
                  ) : null}
                </p>
              ) : null}
              <ConnectionActions id={c.id} label={c.label} revoked={c.status === "revoked"} syncing={c.syncStatus !== "idle"} />
              {c.status !== "revoked" ? <ScanSettingsForm id={c.id} label={c.label} settings={c.settings as MailScanSettings} /> : null}
            </CardContent>
          </Card>
        ))
      )}
    </div>
  );
}
