import Link from "next/link";
import { notFound } from "next/navigation";
import { SourceEditor, TailorForm, VersionActions } from "@/components/cvs/cv-client";
import { LinkedPanel } from "@/components/links/linked-panel";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { featureAllowed } from "@/lib/access/features";
import { requireUser } from "@/lib/auth/guards";
import { getCv, versionsOf } from "@/lib/cv";
import { COMPILE_STATUS_LABELS, type ReadableError } from "@/lib/cv/constants";
import { diffStats, wordDiff } from "@/lib/cv/diff";
import type { Claim } from "@/lib/cv/factcheck";
import type { RepairState } from "@/lib/cv/ai";
import { targetOptions } from "@/lib/cv/targets";
import { formatDateTime } from "@/lib/format";
import { listProjects } from "@/lib/projects";
import { cn } from "@/lib/utils";

export const metadata = { title: "CV" };

const textOf = (files: Record<string, { text: string } | { key: string; size: number }>, path: string) => {
  const f = files[path];
  return f && "text" in f ? f.text : "";
};

export default async function CvPage({ params, searchParams }: PageProps<"/dashboard/cvs/[cvId]">) {
  const { cvId } = await params;
  const sp = await searchParams;
  const ctx = await requireUser({ next: `/dashboard/cvs/${cvId}` });
  if (!/^[0-9a-f-]{36}$/i.test(cvId)) notFound();
  const cv = await getCv(ctx.user.id, cvId);
  if (!cv) notFound();
  const versions = await versionsOf(ctx.user.id, cvId);
  if (!versions.length) notFound();
  const n = Number(sp.v);
  const v = versions.find((x) => x.number === n) ?? versions[0];
  const compareN = Number(sp.compare);
  const other = versions.find((x) => x.number === compareN && x.id !== v.id) ?? null;
  const [targets, projects] = await Promise.all([targetOptions(ctx.user.id), listProjects(ctx.user.id)]);
  const aiAllowed = featureAllowed(ctx.settings.featureFlags, "cv_tailoring", ctx.isAdmin);
  const busy = v.compileStatus === "pending" || v.compileStatus === "compiling" || (v.meta.repair as RepairState | undefined)?.state === "running";
  const unsupported = (v.meta.unsupported as Claim[] | undefined) ?? [];
  const changes = (v.meta.changes as string[] | undefined) ?? [];
  const repair = v.meta.repair as RepairState | undefined;
  const textFiles = Object.fromEntries(Object.entries(cv.draft && cv.draft.basedOn === v.number ? cv.draft.source.files : v.source.files).flatMap(([p, f]) => ("text" in f ? [[p, f.text]] : [])));
  const diff = other ? wordDiff(textOf(other.source.files, other.source.main), textOf(v.source.files, v.source.main)) : null;
  return (
    <div className="grid gap-6">
      {busy ? <meta httpEquiv="refresh" content="4" /> : null}
      <div className="grid gap-2">
        <Link href="/dashboard/cvs" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
          ← CVs and drafts
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          {cv.isBase ? <Badge>Base CV</Badge> : null}
          <Badge variant={v.compileStatus === "ok" ? "secondary" : v.compileStatus === "failed" ? "destructive" : "outline"}>{COMPILE_STATUS_LABELS[v.compileStatus]}</Badge>
          {v.pages ? <Badge variant="outline">{v.pages} page{v.pages === 1 ? "" : "s"}</Badge> : null}
        </div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">
          {cv.name} · v{v.number} <span className="font-normal text-muted-foreground">{v.name}</span>
        </h1>
        <p className="text-sm text-muted-foreground">
          {v.origin} · {formatDateTime(v.createdAt)}
          {v.model ? ` · ${v.model}` : ""}
          {v.durationMs ? ` · compiled in ${(v.durationMs / 1000).toFixed(1)} s` : ""}
        </p>
        <nav aria-label="Versions" className="flex flex-wrap gap-1">
          {versions.map((x) => (
            <Link
              key={x.id}
              href={`/dashboard/cvs/${cvId}?v=${x.number}`}
              aria-current={x.id === v.id ? "page" : undefined}
              className={cn("rounded-full border px-2.5 py-0.5 text-xs", x.id === v.id ? "border-primary bg-primary/10" : "text-muted-foreground hover:text-foreground")}
            >
              v{x.number}
            </Link>
          ))}
        </nav>
        <VersionActions
          version={{ id: v.id, cvId, number: v.number, name: v.name, hasPdf: Boolean(v.pdfKey), status: v.compileStatus }}
          canRepair={v.compileStatus === "failed" && repair?.state !== "running"}
          canShorten={v.compileStatus === "ok" && Boolean(v.pages && v.pageTarget && v.pages > v.pageTarget)}
          aiAllowed={aiAllowed}
        />
      </div>

      {v.compileStatus === "failed" || v.compileStatus === "unavailable" ? (
        <Card className={v.compileStatus === "failed" ? "border-destructive/40" : ""}>
          <CardHeader>
            <CardTitle>
              <h2>{v.compileStatus === "failed" ? "Why it didn't compile" : "Not compiled"}</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            {v.compileError ? <p>{v.compileError}</p> : null}
            {(v.errors as ReadableError[]).map((e, i) => (
              <div key={i} className="rounded-md border p-2">
                <p className="font-medium">
                  {e.line ? `Line ${e.line}: ` : ""}
                  {e.message}
                </p>
                <p className="text-muted-foreground">{e.hint}</p>
              </div>
            ))}
            {repair ? (
              <div className="grid gap-1" role="status">
                <p className="font-medium">{repair.state === "running" ? "Repairing…" : repair.state === "fixed" ? "Fixed by AI repair." : "AI repair stopped."}</p>
                {repair.attempts.map((a) => (
                  <p key={a.versionId}>
                    <Link href={`/dashboard/cvs/${cvId}?v=${a.number}&compare=${v.number}`} className="underline underline-offset-4">
                      v{a.number}
                    </Link>
                    : {a.ok ? "compiles" : "still failing"}
                    {a.explanation ? ` · ${a.explanation}` : ""}
                  </p>
                ))}
                {repair.message ? <p className="text-destructive">{repair.message}</p> : null}
              </div>
            ) : null}
            {v.log ? (
              <details>
                <summary className="cursor-pointer text-muted-foreground">Log</summary>
                <pre className="mt-2 max-h-64 overflow-auto rounded-md bg-muted p-2 text-xs whitespace-pre-wrap">{v.log.slice(-6000)}</pre>
              </details>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {v.warnings.length || unsupported.length || changes.length ? (
        <Card>
          <CardContent className="grid gap-2 pt-6 text-sm">
            {unsupported.length ? (
              <p role="alert" className="text-amber-700 dark:text-amber-400">
                Not found in your sources, check before using: {unsupported.map((c) => c.text).join(", ")}
              </p>
            ) : null}
            {v.warnings.map((w) => (
              <p key={w} className="text-muted-foreground">
                Warning: {w}
              </p>
            ))}
            {changes.length ? (
              <details>
                <summary className="cursor-pointer">What changed</summary>
                <ul className="mt-1 list-disc pl-5">
                  {changes.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </details>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Preview</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {v.pdfKey ? (
              <iframe src={`/api/cvs/versions/${v.id}/pdf`} title={`${cv.name} v${v.number}`} className="h-[80svh] w-full rounded-md border" />
            ) : (
              <p className="text-sm text-muted-foreground">{busy ? "Compiling… this page refreshes when it's done." : "No PDF yet."}</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>{diff ? `Changes from v${other!.number}` : "LaTeX source"}</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            <form className="flex flex-wrap items-center gap-2 text-sm">
              <input type="hidden" name="v" value={v.number} />
              <label htmlFor="compare">Compare with</label>
              <select id="compare" name="compare" defaultValue={other?.number ?? ""} className="h-8 rounded-md border bg-background px-2">
                <option value="">Nothing (edit)</option>
                {versions
                  .filter((x) => x.id !== v.id)
                  .map((x) => (
                    <option key={x.id} value={x.number}>
                      v{x.number} {x.name}
                    </option>
                  ))}
              </select>
              <button type="submit" className="rounded-md border px-2 py-1 hover:bg-muted">
                Show
              </button>
            </form>
            {diff ? (
              <>
                <p className="text-xs text-muted-foreground">
                  +{diffStats(diff).added} words, −{diffStats(diff).removed} words
                </p>
                <pre className="max-h-[70svh] overflow-auto rounded-md border p-3 font-mono text-xs whitespace-pre-wrap">
                  {diff.map((p, i) =>
                    p.type === "same" ? (
                      <span key={i}>{p.text}</span>
                    ) : p.type === "added" ? (
                      <ins key={i} className="bg-emerald-500/20 no-underline">
                        {p.text}
                      </ins>
                    ) : (
                      <del key={i} className="bg-red-500/20">
                        {p.text}
                      </del>
                    ),
                  )}
                </pre>
              </>
            ) : (
              <SourceEditor cvId={cvId} basedOn={v.number} files={textFiles} main={v.source.main} hasDraft={Boolean(cv.draft && cv.draft.basedOn === v.number)} />
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {aiAllowed ? (
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Tailor from v{v.number}</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <TailorForm cvId={cvId} baseVersionId={v.id} targets={targets} projects={projects.map((p) => ({ id: p.id, title: p.title }))} defaultTarget={v.targetType && v.targetId ? `${v.targetType}:${v.targetId}` : undefined} />
            </CardContent>
          </Card>
        ) : null}
        <LinkedPanel userId={ctx.user.id} type="cv_version" id={v.id} title={`Linked to v${v.number}`} />
      </div>
    </div>
  );
}
