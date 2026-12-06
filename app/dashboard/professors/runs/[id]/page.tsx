import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/guards";
import { listProfessorRuns, type ProfResult, type ProfRunProgress, type ProfRunReport } from "@/lib/discovery/professors";
import { formatDateTime } from "@/lib/format";
import { PROF_SKIP_LABELS } from "@/lib/professors/constants";
import { getRun } from "@/lib/research/runs";

export const metadata = { title: "Research report" };

/** The research report for one professor search (BP §6A.2). */
export default async function ProfRunReportPage({ params }: PageProps<"/dashboard/professors/runs/[id]">) {
  const { id } = await params;
  const ctx = await requireUser({ next: `/dashboard/professors/runs/${id}` });
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const run = await getRun(ctx.user.id, id);
  if (!run || run.kind !== "professors") notFound();
  const report = run.report as Partial<ProfRunReport>;
  const counts = (run.progress as Partial<ProfRunProgress>).counts;
  const results = run.results as ProfResult[];
  const others = (await listProfessorRuns(ctx.user.id, 10)).filter((r) => r.id !== id);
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
        <Link href="/dashboard/professors?tab=discover" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
          ← Discover
        </Link>
        <h1 className="mt-1 font-heading text-2xl font-semibold tracking-tight">Research report</h1>
        <p className="text-sm text-muted-foreground">
          {formatDateTime(run.createdAt)} · {run.mode} mode · <Badge variant={run.status === "done" ? "secondary" : run.status === "failed" ? "destructive" : "outline"}>{run.status}</Badge>
          {report.durationMs ? ` · ${Math.round(report.durationMs / 1000)} s` : ""}
          {report.semantic === false ? " · semantic matching off" : report.semantic ? " · semantic matching on" : ""}
        </p>
        {run.error ? <p className="mt-2 text-sm text-destructive">{run.error}</p> : null}
      </div>
      {counts ? (
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4 lg:grid-cols-8">
          {(
            [
              ["Searches", counts.queries],
              ["Pages read", counts.pagesRead],
              ["Pages failed", counts.pagesFailed],
              ["People found", counts.candidates],
              ["Verified", results.length || counts.verified],
              ["Already contacted", counts.alreadyContacted],
              ["Not verifiable", counts.unverifiable],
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
      {report.clusters?.length ? (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Topic clusters</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm">{report.clusters.join(" · ")}</p>
          </CardContent>
        </Card>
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
                  {q.query} <span className="text-muted-foreground">({q.language}, {q.kind}, {q.results} results)</span>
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
                  <span className="text-muted-foreground">
                    {p.status === "read" ? `read, ${p.found ?? 0} person(s)${p.rendered ? ", rendered with a browser" : ""}` : `failed: ${p.reason ?? ""}`}
                  </span>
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
                  <span className="font-medium">{PROF_SKIP_LABELS[s.reason]}</span>: {s.name ? `${s.name} · ` : ""}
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
              <h2>Earlier searches</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="grid gap-1 text-sm">
              {others.map((r) => (
                <li key={r.id}>
                  <Link href={`/dashboard/professors/runs/${r.id}`} className="underline underline-offset-4">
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
