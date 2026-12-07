import Link from "next/link";
import { notFound } from "next/navigation";
import { StatementEditor } from "@/components/cvs/statement-client";
import { LinkedPanel } from "@/components/links/linked-panel";
import { featureAllowed } from "@/lib/access/features";
import { requireUser } from "@/lib/auth/guards";
import { STATEMENT_TYPE_LABELS, countWords } from "@/lib/cv/constants";
import { formatDateTime } from "@/lib/format";
import { describe } from "@/lib/links";
import { listProjects } from "@/lib/projects";
import { getStatement } from "@/lib/statements";

export const metadata = { title: "Statement" };

export default async function StatementPage({ params }: PageProps<"/dashboard/cvs/statements/[id]">) {
  const { id } = await params;
  const ctx = await requireUser({ next: `/dashboard/cvs/statements/${id}` });
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const found = await getStatement(ctx.user.id, id);
  if (!found) notFound();
  const { statement: s, versions } = found;
  const [projects, target] = await Promise.all([listProjects(ctx.user.id), s.targetType && s.targetId ? describe(ctx.user.id, s.targetType, s.targetId) : Promise.resolve(null)]);
  const latest = versions[0] ?? null;
  return (
    <div className="grid gap-6">
      <div>
        <Link href="/dashboard/cvs?type=statement" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
          ← CVs and drafts
        </Link>
        <h1 className="mt-1 font-heading text-2xl font-semibold tracking-tight">{s.title}</h1>
        <p className="text-sm text-muted-foreground">
          {STATEMENT_TYPE_LABELS[s.type]}
          {target ? (
            <>
              {" "}
              for{" "}
              <Link href={target.href} className="underline underline-offset-4">
                {target.title}
              </Link>
            </>
          ) : null}
          {s.wordLimit ? ` · limit ${s.wordLimit} words` : ""}
        </p>
        {s.prompts ? (
          <details className="mt-2 text-sm">
            <summary className="cursor-pointer text-muted-foreground">Prompts</summary>
            <p className="mt-1 whitespace-pre-line">{s.prompts}</p>
          </details>
        ) : null}
      </div>
      <StatementEditor
        id={s.id}
        outline={s.outline ?? ""}
        latest={latest ? { number: latest.number, markdown: latest.markdown } : null}
        wordLimit={s.wordLimit}
        projects={projects.map((p) => ({ id: p.id, title: p.title }))}
        aiAllowed={featureAllowed(ctx.settings.featureFlags, "cv_tailoring", ctx.isAdmin)}
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="grid content-start gap-2 text-sm">
          <h2 className="font-medium">Versions</h2>
          {versions.length ? (
            <ul className="grid gap-1">
              {versions.map((v) => (
                <li key={v.id} className="flex justify-between gap-2">
                  <span>
                    v{v.number} · {v.origin} · {countWords(v.markdown)} words · {formatDateTime(v.createdAt)}
                  </span>
                  <a href={`/api/statements/${s.id}/pdf?v=${v.number}`} className="underline underline-offset-4">
                    PDF
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">No text yet.</p>
          )}
        </section>
        <LinkedPanel userId={ctx.user.id} type="statement" id={s.id} />
      </div>
    </div>
  );
}
