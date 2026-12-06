import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/guards";
import { getRun, listRuns, type RunProgress, type RunReport, type StoredResult } from "@/lib/discovery/opportunities";
import { SKIP_REASON_LABELS } from "@/lib/opportunities/constants";
import { formatDateTime } from "@/lib/format";

export const metadata = { title: "Research report" };

/** The research report for one run (BP §6A.2): queries, pages read, verified vs skipped with reasons, time. */
export default async function RunReportPage({ params }: PageProps<"/dashboard/opportunities/runs/[id]">) {
  const { id } = await params;
  const ctx = await requireUser({ next: `/dashboard/opportunities/runs/${id}` });
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const run = await getRun(ctx.user.id, id);
  if (!run || run.kind !== "opportunities") notFound();
  const report = run.report as Partial<RunReport>;
  const progress = run.progress as Partial<RunProgress>;
  const results = run.results as StoredResult[];
  const others = (await listRuns(ctx.user.id, 10)).filter((r) => r.id !== id);
  const counts = progress.counts;
  const host = (u: string) => {
    try {
      return new URL(u).hostname;
    } catch {
      return u;
    }
  };

  return (
    <div className="grid gap-6">
      <div>
        <Link href="/dashboard/opportunities?tab=discover" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
          ← Discover
        </Link>
        <h1 className="mt-1 font-heading text-2xl font-semibold tracking-tight">Research report</h1>
        <p className="text-sm text-muted-foreground">
          {formatDateTime(run.createdAt)} · {run.mode} mode · <Badge variant={run.status === "done" ? "secondary" : run.status === "failed" ? "destructive" : "outline"}>{run.status}</Badge>
          {report.durationMs ? ` · ${Math.round(report.durationMs / 1000)} s` : ""}
        </p>
        {run.error ? <p className="mt-2 text-sm text-destructive">{run.error}</p> : null}
      </div>
      {counts ? (
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4 lg:grid-cols-7">
          {(
            [
              ["Searches", counts.queries],
              ["Links found", counts.urls],
              ["Pages read", counts.pagesRead],
              ["Pages failed", counts.pagesFailed],
              ["Items extracted", counts.extracted],
              ["Verified results", results.length || counts.verified],
              ["Skipped", counts.skipped],
            ] as const
          ).map(([label, value]) => (
            <div key={label} className="rounded-lg border p-3">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="text-lg font-semibold">{value ?? 0}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Search queries</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {report.queries?.length ? (
            <ol className="grid list-decimal gap-1 pl-5 text-sm">
              {report.queries.map((q, i) => (
                <li key={i}>
                  {q.query} <span className="text-muted-foreground">({q.language}, {q.results} results)</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-muted-foreground">No queries were run.</p>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Pages read</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {report.pages?.length ? (
            <ul className="grid gap-1 text-sm">
              {report.pages.map((p, i) => (
                <li key={i} className="break-all">
                  <a href={p.url} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-4">
                    {host(p.url)}
                  </a>{" "}
                  <span className="text-muted-foreground">{p.status === "read" ? `read, ${p.found ?? 0} item(s)` : `failed: ${p.reason ?? ""}`}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No pages were read.</p>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Skipped, with reasons</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {report.skipped?.length ? (
            <ul className="grid gap-1 text-sm">
              {report.skipped.map((s, i) => (
                <li key={i} className="break-words">
                  <span className="font-medium">{SKIP_REASON_LABELS[s.reason]}</span>: {s.title ? `${s.title} · ` : ""}
                  <a href={s.url} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-4">
                    {host(s.url)}
                  </a>
                  {s.detail ? <span className="text-muted-foreground"> · {s.detail}</span> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Nothing was skipped.</p>
          )}
        </CardContent>
      </Card>
      {others.length ? (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Earlier runs</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="grid gap-1 text-sm">
              {others.map((r) => (
                <li key={r.id}>
                  <Link href={`/dashboard/opportunities/runs/${r.id}`} className="underline underline-offset-4">
                    {formatDateTime(r.createdAt)}
                  </Link>{" "}
                  · {r.mode} · {r.status}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
