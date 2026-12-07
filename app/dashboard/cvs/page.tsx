import { desc, eq } from "drizzle-orm";
import Link from "next/link";
import { Plus } from "lucide-react";
import { CvVersionList } from "@/components/cvs/cv-list";
import { buttonVariants } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { requireUser } from "@/lib/auth/guards";
import { allVersionsBrief } from "@/lib/cv";
import { STATEMENT_TYPE_LABELS } from "@/lib/cv/constants";
import { targetOptions } from "@/lib/cv/targets";
import { db } from "@/lib/db";
import { emailDrafts, professors } from "@/lib/db/schema";
import { formatDate } from "@/lib/format";
import { listStatements } from "@/lib/statements";

export const metadata = { title: "CVs and drafts" };

const str = (v: unknown) => (typeof v === "string" ? v : "");

export default async function CvsPage({ searchParams }: PageProps<"/dashboard/cvs">) {
  const ctx = await requireUser({ next: "/dashboard/cvs" });
  const sp = await searchParams;
  const type = ["cv", "statement", "email"].includes(str(sp.type)) ? str(sp.type) : "all";
  const target = str(sp.target);
  const days = Number(str(sp.days)) || 0;
  const now = new Date();
  const since = days ? new Date(now.getTime() - days * 86_400_000) : null;
  const [versions, stmts, drafts, targets] = await Promise.all([
    allVersionsBrief(ctx.user.id),
    listStatements(ctx.user.id),
    db
      .select({ id: emailDrafts.id, subject: emailDrafts.subject, professorId: emailDrafts.professorId, sentAt: emailDrafts.sentAt, updatedAt: emailDrafts.updatedAt, name: professors.fullName })
      .from(emailDrafts)
      .innerJoin(professors, eq(professors.id, emailDrafts.professorId))
      .where(eq(emailDrafts.userId, ctx.user.id))
      .orderBy(desc(emailDrafts.updatedAt))
      .limit(200),
    targetOptions(ctx.user.id),
  ]);
  const label = new Map(targets.map((t) => [t.value, t.label]));
  const keep = (t: string | null, d: Date) => (!target || t === target) && (!since || d >= since);
  const vRows = versions
    .filter((v) => keep(v.targetType && v.targetId ? `${v.targetType}:${v.targetId}` : null, v.createdAt))
    .map((v) => ({ id: v.id, cvId: v.cvId, cvName: v.cvName, number: v.number, name: v.name, compileStatus: v.compileStatus, hasPdf: Boolean(v.pdfKey), pages: v.pages, target: v.targetType && v.targetId ? (label.get(`${v.targetType}:${v.targetId}`) ?? null) : null, created: formatDate(v.createdAt) }));
  const sRows = stmts.filter((s) => keep(s.targetType && s.targetId ? `${s.targetType}:${s.targetId}` : null, s.updatedAt));
  const dRows = drafts.filter((d) => keep(`professor:${d.professorId}`, d.updatedAt));
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-semibold tracking-tight">CVs and drafts</h1>
          <p className="text-sm text-muted-foreground">Every CV version, statement and email draft. Versions are never overwritten.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/dashboard/cvs/new" className={buttonVariants()}>
            <Plus aria-hidden="true" /> New CV
          </Link>
          <Link href="/dashboard/cvs/statements/new" className={buttonVariants({ variant: "outline" })}>
            New statement
          </Link>
        </div>
      </div>
      <form className="flex flex-wrap items-end gap-2 text-sm">
        <label className="grid gap-1">
          Type
          <NativeSelect name="type" defaultValue={type}>
            <option value="all">All</option>
            <option value="cv">CVs</option>
            <option value="statement">Statements</option>
            <option value="email">Email drafts</option>
          </NativeSelect>
        </label>
        <label className="grid gap-1">
          Target
          <NativeSelect name="target" defaultValue={target}>
            <option value="">Any</option>
            {targets.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="grid gap-1">
          Date
          <NativeSelect name="days" defaultValue={String(days)}>
            <option value="0">Any time</option>
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
          </NativeSelect>
        </label>
        <button type="submit" className={buttonVariants({ variant: "outline" })}>
          Apply
        </button>
      </form>

      {type === "all" || type === "cv" ? (
        <section className="grid gap-2" aria-labelledby="cvs-h">
          <h2 id="cvs-h" className="font-medium">
            CV versions
          </h2>
          {vRows.length ? <CvVersionList rows={vRows} /> : <p className="text-sm text-muted-foreground">{versions.length ? "No CV version matches." : "No CV yet. Start from a template filled from your profile, or upload your LaTeX."}</p>}
        </section>
      ) : null}
      {type === "all" || type === "statement" ? (
        <section className="grid gap-2" aria-labelledby="st-h">
          <h2 id="st-h" className="font-medium">
            Statements and cover letters
          </h2>
          {sRows.length ? (
            <ul className="grid gap-2">
              {sRows.map((s) => (
                <li key={s.id} className="rounded-xl border p-3 text-sm">
                  <Link href={`/dashboard/cvs/statements/${s.id}`} className="font-medium underline-offset-4 hover:underline">
                    {s.title}
                  </Link>
                  <p className="text-xs text-muted-foreground">
                    {STATEMENT_TYPE_LABELS[s.type]}
                    {s.targetType && s.targetId && label.get(`${s.targetType}:${s.targetId}`) ? ` · ${label.get(`${s.targetType}:${s.targetId}`)}` : ""} · {formatDate(s.updatedAt)}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No statements{stmts.length ? " match" : " yet"}.</p>
          )}
        </section>
      ) : null}
      {type === "all" || type === "email" ? (
        <section className="grid gap-2" aria-labelledby="em-h">
          <h2 id="em-h" className="font-medium">
            Email drafts
          </h2>
          {dRows.length ? (
            <ul className="grid gap-2">
              {dRows.map((d) => (
                <li key={d.id} className="rounded-xl border p-3 text-sm">
                  <Link href={`/dashboard/professors/${d.professorId}/email?draft=${d.id}`} className="font-medium underline-offset-4 hover:underline">
                    {d.subject || "(no subject)"}
                  </Link>
                  <p className="text-xs text-muted-foreground">
                    To {d.name} · {d.sentAt ? `sent ${formatDate(d.sentAt)}` : `edited ${formatDate(d.updatedAt)}`}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No email drafts{drafts.length ? " match" : " yet. Write one from a professor's page"}.</p>
          )}
        </section>
      ) : null}
    </div>
  );
}
