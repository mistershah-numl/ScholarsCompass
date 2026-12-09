import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { healthChecks, recentJobs, versions } from "@/lib/admin/system";
import { requireAdmin } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/format";
import { DangerZone, RetryButton } from "./system-client";

export const metadata = { title: "System · Admin" };

export default async function SystemPage() {
  const ctx = await requireAdmin({ next: "/dashboard/admin/system" });
  const [health, jobs, v] = await Promise.all([healthChecks(ctx.settings), recentJobs(), versions(ctx.settings)]);
  const duration = (a: Date, b: Date | null) => (b ? `${Math.round((b.getTime() - a.getTime()) / 1000)} s` : "—");
  return (
    <div className="grid gap-6">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">System</h1>
        <p className="text-sm text-muted-foreground">
          Version {v.app}
          {v.commit ? ` (${v.commit.slice(0, 7)})` : ""} · settings version {v.settingsVersion} · migrations{" "}
          {v.migrations.applied === null ? "unknown" : `${v.migrations.applied} of ${v.migrations.expected} applied`}
          {v.migrations.applied !== null && v.migrations.applied < v.migrations.expected ? " — run pnpm db:migrate" : ""}
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Health</h2>
          </CardTitle>
          <CardDescription>AI and search keys are tested from AI → Keys.</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="grid gap-2 text-sm">
            {health.map((h) => (
              <li key={h.name} className="flex flex-wrap items-center gap-2">
                <Badge variant={h.status === "ok" ? "secondary" : h.status === "error" ? "destructive" : "outline"}>{h.status === "ok" ? "OK" : h.status === "error" ? "Error" : "Not set up"}</Badge>
                <span className="font-medium">{h.name}</span>
                <span className="text-muted-foreground">
                  {h.message}
                  {h.latencyMs !== undefined ? ` (${h.latencyMs} ms)` : ""}
                </span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Searches</h2>
          </CardTitle>
          <CardDescription>The 30 most recent discovery runs. Users start new runs themselves.</CardDescription>
        </CardHeader>
        <CardContent>
          {jobs.runs.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Started</TableHead>
                  <TableHead>User</TableHead>
                  <TableHead>Kind</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Duration</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {jobs.runs.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>{formatDateTime(r.createdAt)}</TableCell>
                    <TableCell className="text-xs">{r.email ?? "—"}</TableCell>
                    <TableCell>
                      {r.kind} ({r.mode})
                    </TableCell>
                    <TableCell className={r.status === "failed" ? "text-destructive" : ""}>
                      {r.status}
                      {r.error ? <span className="block text-xs">{r.error}</span> : null}
                    </TableCell>
                    <TableCell>{duration(r.createdAt, r.finishedAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="text-sm text-muted-foreground">No runs yet.</p>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Failed jobs (14 days)</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 text-sm">
          {jobs.docs.length + jobs.compiles.length + jobs.mailboxes.length === 0 ? <p className="text-muted-foreground">Nothing failed.</p> : null}
          {jobs.docs.map((d) => (
            <div key={d.id} className="flex flex-wrap items-center justify-between gap-2">
              <span>
                Document “{d.name}” · {d.email} · {d.reason ?? "failed"} · {formatDateTime(d.updatedAt)}
              </span>
              <RetryButton kind="document" id={d.id} />
            </div>
          ))}
          {jobs.compiles.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center justify-between gap-2">
              <span>
                CV compile {c.cvName} v{c.number} · {c.email} · {c.error ?? "failed"} · {formatDateTime(c.createdAt)}
              </span>
              <RetryButton kind="compile" id={c.id} />
            </div>
          ))}
          {jobs.mailboxes.map((m) => (
            <div key={m.id} className="flex flex-wrap items-center justify-between gap-2">
              <span>
                Mailbox sync {m.label} · {m.email} · {m.error} · {formatDateTime(m.updatedAt)}
              </span>
              {m.status === "active" ? <RetryButton kind="mailbox" id={m.id} /> : <span className="text-xs text-muted-foreground">The user must reconnect it</span>}
            </div>
          ))}
        </CardContent>
      </Card>
      {ctx.isOwner ? (
        <Card className="border-destructive/40">
          <CardHeader>
            <CardTitle>
              <h2>Danger zone</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <DangerZone maintenance={ctx.settings.maintenanceMode} />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
