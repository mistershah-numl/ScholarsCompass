import { and, desc, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CopyContextButton } from "@/components/chat/copy-context";
import { ChatPanel } from "@/components/chat/chat-panel";
import { TailorForm } from "@/components/cvs/cv-client";
import { LinkedItems } from "@/components/links/linked-items";
import { TrackingPanel } from "@/components/opportunities/tracking-panel";
import { OutreachPanel } from "@/components/professors/detail-actions";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { WorkspaceSplit } from "@/components/workspace/split";
import { featureAllowed } from "@/lib/access/features";
import { requireUser } from "@/lib/auth/guards";
import { baseVersion } from "@/lib/cv";
import { COMPILE_STATUS_LABELS, STATEMENT_TYPE_LABELS } from "@/lib/cv/constants";
import { targetOptions } from "@/lib/cv/targets";
import { db } from "@/lib/db";
import { cvVersions, cvs, emailDrafts, statements } from "@/lib/db/schema";
import { formatDate } from "@/lib/format";
import { listChatThreads, listMessages } from "@/lib/chat";
import { linksOf } from "@/lib/links";
import { getOpportunity } from "@/lib/opportunities";
import { getProfessor, suggestNoResponse } from "@/lib/professors";
import type { OutreachStatus } from "@/lib/professors/constants";
import { getProfile } from "@/lib/profile";
import { listProjects } from "@/lib/projects";
import { cn } from "@/lib/utils";

export const metadata = { title: "Application workspace" };

const TABS = [
  ["cv", "CV"],
  ["statement", "Statement"],
  ["email", "Email"],
  ["notes", "Notes"],
] as const;

export default async function WorkspacePage({ searchParams }: PageProps<"/dashboard/workspace">) {
  const ctx = await requireUser({ next: "/dashboard/workspace" });
  const sp = await searchParams;
  const m = typeof sp.target === "string" ? sp.target.match(/^(opportunity|professor):([0-9a-f-]{36})$/i) : null;
  if (!m) notFound();
  const type = m[1] as "opportunity" | "professor";
  const id = m[2];
  const tab = (TABS.find(([k]) => k === sp.tab)?.[0] ?? "cv") as (typeof TABS)[number][0];
  const opp = type === "opportunity" ? await getOpportunity(ctx.user.id, id) : null;
  const prof = type === "professor" ? await getProfessor(ctx.user.id, id) : null;
  if (!opp && !prof) notFound();
  const title = opp ? opp.opp.title : prof!.prof.fullName;
  const [profile, links, projects, base, targets, versions, stmts, drafts] = await Promise.all([
    getProfile(ctx.user.id),
    linksOf(ctx.user.id, type, id),
    listProjects(ctx.user.id),
    baseVersion(ctx.user.id),
    targetOptions(ctx.user.id),
    db
      .select({ id: cvVersions.id, cvId: cvVersions.cvId, number: cvVersions.number, name: cvVersions.name, status: cvVersions.compileStatus, pages: cvVersions.pages, cvName: cvs.name, createdAt: cvVersions.createdAt })
      .from(cvVersions)
      .innerJoin(cvs, eq(cvs.id, cvVersions.cvId))
      .where(and(eq(cvVersions.userId, ctx.user.id), eq(cvVersions.targetType, type), eq(cvVersions.targetId, id)))
      .orderBy(desc(cvVersions.createdAt)),
    db.select().from(statements).where(and(eq(statements.userId, ctx.user.id), eq(statements.targetType, type), eq(statements.targetId, id))).orderBy(desc(statements.updatedAt)),
    type === "professor" ? db.select().from(emailDrafts).where(and(eq(emailDrafts.userId, ctx.user.id), eq(emailDrafts.professorId, id))).orderBy(desc(emailDrafts.updatedAt)) : Promise.resolve([]),
  ]);
  const aiAllowed = featureAllowed(ctx.settings.featureFlags, "cv_tailoring", ctx.isAdmin);
  const chatAllowed = featureAllowed(ctx.settings.featureFlags, "contextual_chat", ctx.isAdmin);
  const href = (t: string) => `/dashboard/workspace?target=${type}:${id}&tab=${t}`;
  const verified = prof ? prof.emails.filter((e) => e.state === "verified").map((e) => e.email) : [];

  const left = (
    <div className="grid content-start gap-4">
      <section className="grid gap-1 rounded-xl border p-4 text-sm">
        <h2 className="font-medium">{opp ? "Requirements" : "What they ask"}</h2>
        {opp ? (
          <>
            {opp.deadlines.length ? <p>Deadline{opp.deadlines.length > 1 ? "s" : ""}: {opp.deadlines.map((d) => `${formatDate(d.dueAt)}${d.label ? ` (${d.label})` : ""}`).join(", ")}</p> : <p className="text-muted-foreground">No deadline stated.</p>}
            {opp.opp.requiredDocuments.length ? <p>Documents: {opp.opp.requiredDocuments.join(", ")}</p> : null}
            {opp.opp.instructions ? <blockquote className="border-l-2 pl-3 whitespace-pre-line">{opp.opp.instructions}</blockquote> : null}
            <a href={opp.opp.officialUrl} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-4">
              Official page
            </a>
          </>
        ) : (
          <>
            <p>
              {prof!.prof.university}
              {prof!.prof.department ? `, ${prof!.prof.department}` : ""}
            </p>
            {prof!.prof.recruiting ? <p>Recruiting: “{prof!.prof.recruiting.quote}”</p> : null}
            {prof!.prof.applicationInstructions ? <blockquote className="border-l-2 pl-3 whitespace-pre-line">{prof!.prof.applicationInstructions}</blockquote> : null}
            <a href={prof!.prof.profileUrl} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-4">
              Profile page
            </a>
          </>
        )}
      </section>
      <section className="grid gap-2 rounded-xl border p-4">
        <h2 className="text-sm font-medium">Linked projects (star to highlight when tailoring)</h2>
        <LinkedItems from={{ type, id }} items={links} types={["project", "document", "statement", "cv_version"]} />
      </section>
      {chatAllowed ? (
        <section className="grid gap-2 rounded-xl border p-4">
          <h2 className="text-sm font-medium">Assistant</h2>
          <p className="text-xs text-muted-foreground">It can propose a tailored CV (“make the CV focus on security research”) or links; you apply them.</p>
          <EntityChatForWorkspace userId={ctx.user.id} type={type} id={id} />
        </section>
      ) : null}
    </div>
  );

  const right = (
    <div className="grid content-start gap-4">
      <nav aria-label="Workspace tabs" className="flex gap-1 border-b">
        {TABS.map(([k, label]) => (
          <Link key={k} href={href(k)} aria-current={tab === k ? "page" : undefined} className={cn("-mb-px border-b-2 px-3 py-2 text-sm", tab === k ? "border-primary font-medium" : "border-transparent text-muted-foreground hover:text-foreground")}>
            {label}
          </Link>
        ))}
      </nav>
      {tab === "cv" ? (
        <div className="grid gap-4">
          {versions.length ? (
            <ul className="grid gap-2">
              {versions.map((v) => (
                <li key={v.id} className="flex flex-wrap items-center gap-2 rounded-xl border p-3 text-sm">
                  <Link href={`/dashboard/cvs/${v.cvId}?v=${v.number}`} className="min-w-0 flex-1 font-medium underline-offset-4 hover:underline">
                    {v.cvName} · v{v.number} {v.name}
                  </Link>
                  <Badge variant={v.status === "ok" ? "secondary" : v.status === "failed" ? "destructive" : "outline"}>{COMPILE_STATUS_LABELS[v.status]}</Badge>
                  {v.pages ? <span className="text-xs text-muted-foreground">{v.pages} p.</span> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No CV made for this target yet.</p>
          )}
          {base ? (
            aiAllowed ? (
              <div className="rounded-xl border p-4">
                <h3 className="mb-2 text-sm font-medium">Tailor the base CV for {title}</h3>
                <TailorForm cvId={base.cvId} baseVersionId={base.id} targets={targets} projects={projects.map((p) => ({ id: p.id, title: p.title }))} defaultTarget={`${type}:${id}`} />
              </div>
            ) : null
          ) : (
            <p className="text-sm">
              <Link href="/dashboard/cvs/new" className={buttonVariants({ variant: "outline" })}>
                Create your base CV first
              </Link>
            </p>
          )}
        </div>
      ) : null}
      {tab === "statement" ? (
        <div className="grid gap-3 text-sm">
          {stmts.length ? (
            <ul className="grid gap-2">
              {stmts.map((s) => (
                <li key={s.id} className="rounded-xl border p-3">
                  <Link href={`/dashboard/cvs/statements/${s.id}`} className="font-medium underline-offset-4 hover:underline">
                    {s.title}
                  </Link>
                  <p className="text-xs text-muted-foreground">{STATEMENT_TYPE_LABELS[s.type]}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">No statement for this target yet.</p>
          )}
          <div>
            <Link href={`/dashboard/cvs/statements/new?target=${type}:${id}`} className={buttonVariants({ variant: "outline" })}>
              New statement or cover letter
            </Link>
          </div>
        </div>
      ) : null}
      {tab === "email" ? (
        type === "professor" ? (
          <div className="grid gap-3 text-sm">
            {drafts.length ? (
              <ul className="grid gap-2">
                {drafts.map((d) => (
                  <li key={d.id} className="rounded-xl border p-3">
                    <Link href={`/dashboard/professors/${id}/email?draft=${d.id}`} className="font-medium underline-offset-4 hover:underline">
                      {d.subject || "(no subject)"}
                    </Link>
                    <p className="text-xs text-muted-foreground">{d.sentAt ? `Sent ${formatDate(d.sentAt)}` : `Edited ${formatDate(d.updatedAt)}`}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">No email drafts yet.</p>
            )}
            {verified.length ? (
              <div>
                <Link href={`/dashboard/professors/${id}/email`} className={buttonVariants({ variant: "outline" })}>
                  Write an email
                </Link>
              </div>
            ) : (
              <p className="text-muted-foreground">Add a verified email on their page before drafting.</p>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Emails are written to professors. Link a professor to this opportunity, then open their workspace to draft one.</p>
        )
      ) : null}
      {tab === "notes" ? (
        opp ? (
          opp.saved ? (
            <TrackingPanel
              savedId={opp.saved.id}
              checklist={opp.saved.checklist}
              defaults={{
                priority: opp.saved.priority,
                personalDeadline: opp.saved.personalDeadline ?? "",
                notes: opp.saved.notes ?? "",
                applicationRef: opp.saved.applicationRef ?? "",
                submittedAt: opp.saved.submittedAt ?? "",
                decisionAt: opp.saved.decisionAt ?? "",
                outcome: opp.saved.outcome ?? "",
              }}
            />
          ) : (
            <p className="text-sm text-muted-foreground">
              Save this opportunity to keep a checklist and notes.{" "}
              <Link href={`/dashboard/opportunities/${id}`} className="underline underline-offset-4">
                Open it
              </Link>
            </p>
          )
        ) : prof!.outreach ? (
          <OutreachPanel
            outreachId={prof!.outreach.id}
            professorId={id}
            defaults={{ priority: prof!.outreach.priority ?? "", followUpAt: prof!.outreach.followUpAt ? prof!.outreach.followUpAt.toISOString().slice(0, 10) : "", nextAction: prof!.outreach.nextAction ?? "", notes: prof!.outreach.notes ?? "" }}
            emails={verified}
            suggestNoResponse={suggestNoResponse(prof!.outreach.status as OutreachStatus, prof!.events, new Date())}
          />
        ) : (
          <p className="text-sm text-muted-foreground">
            Save this professor to keep notes.{" "}
            <Link href={`/dashboard/professors/${id}`} className="underline underline-offset-4">
              Open their page
            </Link>
          </p>
        )
      ) : null}
    </div>
  );

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href={type === "opportunity" ? `/dashboard/opportunities/${id}` : `/dashboard/professors/${id}`} className="text-sm text-muted-foreground underline-offset-4 hover:underline">
            ← {title}
          </Link>
          <h1 className="mt-1 font-heading text-2xl font-semibold tracking-tight">Prepare: {title}</h1>
        </div>
        <CopyContextButton scope="application" entityId={id} mode={type} />
      </div>
      <WorkspaceSplit initial={profile.preferences.workspaceSplit ?? 50} left={left} right={right} leftLabel="Target and assistant" rightLabel="CV, statement, email, notes" />
    </div>
  );
}

async function EntityChatForWorkspace({ userId, type, id }: { userId: string; type: "opportunity" | "professor"; id: string }) {
  const threads = (await listChatThreads(userId, "application", id)).filter((t) => t.mode === type);
  const first = threads[0] ?? null;
  const messages = first ? await listMessages(userId, first.id) : [];
  return <ChatPanel scope="application" entityId={id} mode={type} threads={threads} initialThreadId={first?.id ?? null} initialMessages={messages} suggestions={["What is still missing in this application?", "Make the CV focus on my research projects."]} allowNotes={false} />;
}

