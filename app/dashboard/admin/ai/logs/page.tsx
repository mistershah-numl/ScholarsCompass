import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AI_FEATURES } from "@/lib/ai/constants";
import { parseAiSettings } from "@/lib/ai/settings";
import { errorDashboard, searchLogs } from "@/lib/admin/ai-logs";
import { requireAdmin } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/format";

export const metadata = { title: "AI logs · Admin" };
const str = (v: unknown) => (typeof v === "string" ? v.slice(0, 120) : "");

export default async function AiLogsPage({ searchParams }: PageProps<"/dashboard/admin/ai/logs">) {
  const ctx = await requireAdmin({ next: "/dashboard/admin/ai/logs" });
  const sp = await searchParams;
  const f = {
    email: str(sp.email) || undefined,
    feature: (AI_FEATURES as readonly string[]).includes(str(sp.feature)) ? str(sp.feature) : undefined,
    status: sp.status === "ok" || sp.status === "error" ? sp.status : undefined,
    model: str(sp.model) || undefined,
    days: [1, 7, 30, 90].includes(Number(sp.days)) ? Number(sp.days) : 7,
  } as const;
  const page = Math.max(1, Number(sp.page) || 1);
  const ai = parseAiSettings(ctx.settings.ai);
  const [{ rows, total }, errors] = await Promise.all([searchLogs(f, page), errorDashboard()]);
  const pages = Math.max(1, Math.ceil(total / 50));
  const qs = (p: number) => new URLSearchParams({ ...(f.email ? { email: f.email } : {}), ...(f.feature ? { feature: f.feature } : {}), ...(f.status ? { status: f.status } : {}), ...(f.model ? { model: f.model } : {}), days: String(f.days), page: String(p) }).toString();
  return (
    <div className="grid gap-6">
      <p className="text-sm text-muted-foreground">
        Metadata for every request is always kept. Full prompts and responses are {ai.storePromptBodies ? `stored for ${ai.logRetentionDays} days` : "not stored (turn it on in Policy & limits)"}. Opening a stored conversation is audited.
      </p>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Errors (7 days)</h2>
          </CardTitle>
          <CardDescription>Where requests fail most, with the safe messages users saw.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 text-sm md:grid-cols-3">
          {[
            ["By feature", errors.byFeature],
            ["By provider", errors.byProvider],
          ].map(([title, list]) => (
            <div key={title as string}>
              <h3 className="mb-1 font-medium">{title as string}</h3>
              {(list as { key: string; errors: number; total: number }[]).length ? (
                (list as { key: string; errors: number; total: number }[]).map((r) => (
                  <p key={r.key}>
                    {r.key}: {r.errors} of {r.total} ({Math.round((r.errors / r.total) * 100)}%)
                  </p>
                ))
              ) : (
                <p className="text-muted-foreground">No failures.</p>
              )}
            </div>
          ))}
          <div>
            <h3 className="mb-1 font-medium">Top messages</h3>
            {errors.messages.length ? errors.messages.map((m, i) => <p key={i}>{m.n}× {m.message ?? m.code ?? "Unknown"}</p>) : <p className="text-muted-foreground">No failures.</p>}
          </div>
        </CardContent>
      </Card>
      <form className="flex flex-wrap items-end gap-2 text-sm">
        <label className="grid gap-1">
          User
          <input name="email" defaultValue={f.email} placeholder="email" className="h-9 rounded-md border bg-background px-2" />
        </label>
        <label className="grid gap-1">
          Feature
          <select name="feature" defaultValue={f.feature ?? ""} className="h-9 rounded-md border bg-background px-2">
            <option value="">Any</option>
            {AI_FEATURES.map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1">
          Status
          <select name="status" defaultValue={f.status ?? ""} className="h-9 rounded-md border bg-background px-2">
            <option value="">Any</option>
            <option value="ok">OK</option>
            <option value="error">Error</option>
          </select>
        </label>
        <label className="grid gap-1">
          Model
          <input name="model" defaultValue={f.model} className="h-9 rounded-md border bg-background px-2" />
        </label>
        <label className="grid gap-1">
          Period
          <select name="days" defaultValue={String(f.days)} className="h-9 rounded-md border bg-background px-2">
            <option value="1">24 hours</option>
            <option value="7">7 days</option>
            <option value="30">30 days</option>
            <option value="90">90 days</option>
          </select>
        </label>
        <button type="submit" className={buttonVariants({ variant: "outline" })}>
          Search
        </button>
      </form>
      {rows.length ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>When</TableHead>
              <TableHead>User</TableHead>
              <TableHead>Feature</TableHead>
              <TableHead>Model</TableHead>
              <TableHead>Key</TableHead>
              <TableHead>Tokens</TableHead>
              <TableHead>Cost</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(({ usage: u, email, hasBody }) => (
              <TableRow key={u.requestId}>
                <TableCell>
                  <Link href={`/dashboard/admin/ai/logs/${u.requestId}`} className="underline underline-offset-4">
                    {formatDateTime(u.createdAt)}
                  </Link>
                  {hasBody ? <span className="ml-1 text-xs text-muted-foreground">(body)</span> : null}
                </TableCell>
                <TableCell className="text-xs">{email ?? "system"}</TableCell>
                <TableCell>{u.feature}</TableCell>
                <TableCell className="text-xs">{u.model}</TableCell>
                <TableCell>{u.keySource}</TableCell>
                <TableCell className="tabular-nums">
                  {u.tokensIn}/{u.tokensOut}
                </TableCell>
                <TableCell className="tabular-nums">{u.estCostUsd !== null ? `$${Number(u.estCostUsd).toFixed(4)}` : "—"}</TableCell>
                <TableCell className={u.status === "error" ? "text-destructive" : ""}>{u.status === "error" ? (u.errorMessage ?? "error") : "ok"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <p className="text-sm text-muted-foreground">No requests match.</p>
      )}
      {pages > 1 ? (
        <nav aria-label="Pages" className="flex items-center gap-3 text-sm">
          {page > 1 ? (
            <Link href={`/dashboard/admin/ai/logs?${qs(page - 1)}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
              Previous
            </Link>
          ) : null}
          <span>
            Page {page} of {pages}
          </span>
          {page < pages ? (
            <Link href={`/dashboard/admin/ai/logs?${qs(page + 1)}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
              Next
            </Link>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}
