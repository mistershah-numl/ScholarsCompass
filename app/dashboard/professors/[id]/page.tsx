import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { flag, formatDay, formatInstant } from "@/components/opportunities/bits";
import { safeHost } from "@/components/professors/discover-panel";
import { AddEmailForm, CopyButton, OutreachPanel, ProfDetailActions } from "@/components/professors/detail-actions";
import { ThreadActions } from "@/components/professors/mailbox-thread";
import { CopyContextButton } from "@/components/chat/copy-context";
import { GatedEntityChat } from "@/components/chat/chat-gate";
import { LinkedPanel } from "@/components/links/linked-panel";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/guards";
import { embedderFor, getStoredEmbedding } from "@/lib/embeddings";
import { listThreads } from "@/lib/mailbox";
import { FOLLOW_UP_LEVEL_LABELS, MAIL_OUTCOME_LABELS } from "@/lib/mailbox/constants";
import { LINK_STATUS_LABELS } from "@/lib/opportunities/constants";
import { getProfessor, getProfessorHistory, relatedProfessors, suggestNoResponse, type Professor } from "@/lib/professors";
import { PROF_SUGGESTABLE_FIELDS } from "@/lib/professors/admin";
import {
  ACTIVITY_LABELS,
  DRAFT_PURPOSE_LABELS,
  EMAIL_STATE_LABELS,
  OUTREACH_STATUS_LABELS,
  PROFESSOR_TITLE_LABELS,
  type DraftPurpose,
  type OutreachStatus,
} from "@/lib/professors/constants";
import { countryName } from "@/lib/profile/reference";
import { cn } from "@/lib/utils";

export async function generateMetadata() {
  return { title: "Professor" };
}

const VIEWS = [
  ["overview", "Overview"],
  ["publications", "Publications"],
  ["outreach", "Outreach"],
  ["related", "Related"],
  ["chat", "Ask AI"],
] as const;
type View = (typeof VIEWS)[number][0];

export default async function ProfessorPage({ params, searchParams }: PageProps<"/dashboard/professors/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  const ctx = await requireUser({ next: `/dashboard/professors/${id}` });
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const found = await getProfessor(ctx.user.id, id);
  if (!found) notFound();
  const { prof, emails, works, outreach, events, drafts } = found;
  const view: View = (VIEWS.map((v) => v[0]) as string[]).includes(String(sp.view)) ? (sp.view as View) : "overview";
  const isOwnPrivate = prof.visibility === "private" && prof.createdBy === ctx.user.id;
  const verified = emails.filter((e) => e.state === "verified");
  const now = new Date();
  const mailThreads = view === "outreach" ? await listThreads(ctx.user.id, { professorId: prof.id }) : [];

  return (
    <div className="grid gap-6">
      <div className="grid gap-3">
        <Link href={outreach ? `/dashboard/professors?tab=to_contact` : "/dashboard/professors?tab=catalog"} className="text-sm text-muted-foreground underline-offset-4 hover:underline">
          ← Professors
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          {outreach ? <Badge variant="secondary">{OUTREACH_STATUS_LABELS[outreach.status]}</Badge> : null}
          {outreach?.priority ? <Badge variant={outreach.priority === "A" ? "default" : "outline"}>Priority {outreach.priority}</Badge> : null}
          {prof.recruiting ? <Badge variant="secondary">Taking students</Badge> : null}
          {prof.verificationStatus === "verified" ? <Badge variant="outline">Affiliation verified</Badge> : null}
          {prof.verificationStatus === "needs_review" ? <Badge variant="destructive">Needs review</Badge> : null}
          {prof.doNotEmail ? <Badge variant="destructive">Asks not to be emailed</Badge> : null}
          {prof.visibility === "private" ? <Badge variant="outline">Added by you · private</Badge> : null}
          {prof.flagged ? <Badge variant="destructive">Reported, under review</Badge> : null}
        </div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">{prof.fullName}</h1>
        <p className="text-muted-foreground">
          {[PROFESSOR_TITLE_LABELS[prof.title], prof.department, prof.university, [prof.city, prof.country ? `${flag(prof.country)} ${countryName(prof.country)}` : null].filter(Boolean).join(", ")]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {prof.movedFrom ? (
          <p className="text-sm">
            Moved from <span className="font-medium">{prof.movedFrom}</span>. The current university is confirmed on an official page; emails from the old university are marked outdated.
          </p>
        ) : null}
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <a href={prof.profileUrl} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 underline underline-offset-4">
            <ExternalLink className="size-3.5" aria-hidden="true" /> Official profile
          </a>
          {prof.labUrl ? (
            <a href={prof.labUrl} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 underline underline-offset-4">
              <ExternalLink className="size-3.5" aria-hidden="true" /> {prof.lab ?? "Lab page"}
            </a>
          ) : null}
          {prof.orcid ? (
            <a href={`https://orcid.org/${prof.orcid}`} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-4">
              ORCID
            </a>
          ) : null}
          {prof.openalexId ? (
            <a href={`https://openalex.org/${prof.openalexId}`} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-4">
              OpenAlex
            </a>
          ) : null}
          {prof.semanticScholarId ? (
            <a href={`https://www.semanticscholar.org/author/${prof.semanticScholarId}`} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-4">
              Semantic Scholar
            </a>
          ) : null}
          {prof.dblpPid ? (
            <a href={`https://dblp.org/pid/${prof.dblpPid}.html`} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-4">
              DBLP
            </a>
          ) : null}
          <span className="text-muted-foreground">
            Link: {LINK_STATUS_LABELS[prof.linkStatus]}
            {prof.lastCheckedAt ? ` · checked ${formatDay(prof.lastCheckedAt)}` : ""}
          </span>
        </div>
        <ProfDetailActions
          professorId={prof.id}
          name={prof.fullName}
          outreach={outreach ? { id: outreach.id, status: outreach.status as OutreachStatus } : null}
          canDraft={verified.length > 0}
          isOwnPrivate={isOwnPrivate}
          isCatalog={prof.visibility === "catalog"}
          editableFields={PROF_SUGGESTABLE_FIELDS}
        />
        <div className="flex flex-wrap gap-2">
          <CopyContextButton scope="professor" entityId={prof.id} />
          <Link href={`/dashboard/workspace?target=professor:${prof.id}`} className={buttonVariants({ variant: "outline" })}>
            Prepare application
          </Link>
        </div>
      </div>

      <nav aria-label="Professor sections" className="flex gap-1 overflow-x-auto border-b">
        {VIEWS.map(([key, label]) => (
          <Link
            key={key}
            href={`/dashboard/professors/${prof.id}?view=${key}`}
            aria-current={view === key ? "page" : undefined}
            className={cn("-mb-px shrink-0 border-b-2 px-3 py-2 text-sm", view === key ? "border-primary font-medium" : "border-transparent text-muted-foreground hover:text-foreground")}
          >
            {label}
          </Link>
        ))}
      </nav>

      {view === "overview" ? (
        <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
          <div className="grid content-start gap-6">
            <Card>
              <CardHeader>
                <CardTitle>Research</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3 text-sm">
                {prof.researchAreas.length ? <p>{prof.researchAreas.join(" · ")}</p> : <p className="text-muted-foreground">No research areas stated on the official page.</p>}
                {prof.researchSummary ? <p>{prof.researchSummary}</p> : null}
                {prof.lab ? (
                  <p>
                    <span className="font-medium">Lab: </span>
                    {prof.lab}
                  </p>
                ) : null}
                <p>
                  <span className="font-medium">Activity: </span>
                  {ACTIVITY_LABELS[prof.activityLevel]}
                  {prof.recentPaperCount !== null ? ` (${prof.recentPaperCount} papers in the last 3 years)` : ""}
                </p>
                {prof.supervisionLanguages.length ? (
                  <p>
                    <span className="font-medium">Supervises in: </span>
                    {prof.supervisionLanguages.join(", ")}
                  </p>
                ) : null}
              </CardContent>
            </Card>
            {prof.recruiting || prof.applicationInstructions ? (
              <Card>
                <CardHeader>
                  <CardTitle>For prospective students</CardTitle>
                </CardHeader>
                <CardContent className="grid gap-3 text-sm">
                  {prof.recruiting ? (
                    <blockquote className="border-l-2 border-primary pl-3 italic">
                      “{prof.recruiting.quote}”{" "}
                      <a href={prof.recruiting.url} target="_blank" rel="noopener noreferrer nofollow" className="text-xs not-italic underline underline-offset-4">
                        {safeHost(prof.recruiting.url)}
                      </a>
                    </blockquote>
                  ) : null}
                  {prof.applicationInstructions ? <p className="whitespace-pre-line">{prof.applicationInstructions}</p> : null}
                </CardContent>
              </Card>
            ) : null}
            <Evidence prof={prof} />
            <History id={prof.id} />
          </div>
          <Card className="h-fit">
            <CardHeader>
              <CardTitle>Email</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm">
              {emails.length ? (
                <ul className="grid gap-2">
                  {emails.map((e) => (
                    <li key={e.id} className={cn("grid gap-0.5", e.state === "outdated" && "text-muted-foreground")}>
                      <span className="flex items-center gap-1">
                        <span className={cn("break-all font-medium", e.state === "outdated" && "line-through")}>{e.email}</span>
                        {e.state !== "outdated" ? <CopyButton text={e.email} label={`Copy ${e.email}`} /> : null}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {EMAIL_STATE_LABELS[e.state]}
                        {e.sourceUrl ? (
                          <>
                            {" · "}
                            <a href={e.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-4">
                              {safeHost(e.sourceUrl)}
                            </a>
                          </>
                        ) : null}
                        {e.addedBy ? " · added by you" : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground">No email was found on an official page. Addresses are never guessed; add one with the page that shows it.</p>
              )}
              {!verified.length && emails.length ? <p className="text-xs text-muted-foreground">Drafting needs a verified address.</p> : null}
              {prof.doNotEmail ? <p className="text-destructive">Their page asks students not to email. Read their instructions first.</p> : null}
              <AddEmailForm professorId={prof.id} defaultSource={prof.profileUrl} />
            </CardContent>
          </Card>
        </div>
      ) : null}

      {view === "publications" ? (
        <section aria-labelledby="pubs" className="grid gap-3">
          <h2 id="pubs" className="font-medium">
            Recent publications
          </h2>
          {works.length ? (
            <ul className="grid gap-2 text-sm">
              {works.map((w) => (
                <li key={w.id} className="rounded-lg border p-3">
                  {w.url ? (
                    <a href={w.url} target="_blank" rel="noopener noreferrer nofollow" className="font-medium underline-offset-4 hover:underline">
                      {w.title}
                    </a>
                  ) : (
                    <span className="font-medium">{w.title}</span>
                  )}
                  <span className="block text-xs text-muted-foreground">
                    {[w.year, w.venue, w.coauthors.length ? `with ${w.coauthors.slice(0, 5).join(", ")}${w.coauthors.length > 5 ? "…" : ""}` : null, `via ${w.source}`].filter(Boolean).join(" · ")}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-lg border p-6 text-center text-sm text-muted-foreground">
              No publications are stored. They come from OpenAlex, Semantic Scholar or DBLP when a matching scholarly profile is found; use Re-check to try again.
            </p>
          )}
        </section>
      ) : null}

      {view === "outreach" ? (
        outreach ? (
          <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
            <OutreachPanel
              outreachId={outreach.id}
              professorId={prof.id}
              defaults={{
                priority: outreach.priority ?? "",
                followUpAt: outreach.followUpAt ? outreach.followUpAt.toISOString().slice(0, 10) : "",
                nextAction: outreach.nextAction ?? "",
                notes: outreach.notes ?? "",
              }}
              emails={verified.map((e) => e.email)}
              suggestNoResponse={suggestNoResponse(outreach.status as OutreachStatus, events, now)}
            />
            <div className="grid content-start gap-6">
              {mailThreads.length ? (
                <Card>
                  <CardHeader>
                    <CardTitle>From your mailbox</CardTitle>
                  </CardHeader>
                  <CardContent className="grid gap-4 text-sm">
                    {mailThreads.map(({ thread: t, label }) => (
                      <div key={t.id} className="grid gap-1">
                        <p className="font-medium">{t.subject || "(no subject)"}</p>
                        <p className="text-xs text-muted-foreground">
                          {label} · {t.recipientEmail} · first sent {formatDay(t.firstSentAt)}
                          {t.sentCount > 1 ? ` · ${t.sentCount - 1} follow-up${t.sentCount === 2 ? "" : "s"}` : ""}
                        </p>
                        <p>
                          {MAIL_OUTCOME_LABELS[t.outcome]}
                          {t.outcomeQuote ? <q className="ml-1 text-muted-foreground italic">{t.outcomeQuote}</q> : null}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Follow up: {FOLLOW_UP_LEVEL_LABELS[t.recommendation]}. {t.recommendationReason}
                        </p>
                        {t.suggestion === "pending" && t.suggestedStatus ? (
                          <ThreadActions
                            threadId={t.id}
                            recipient={prof.fullName}
                            suggestion={{ status: t.suggestedStatus as OutreachStatus }}
                            linked={null}
                            hideLinking
                            canFindAddress={false}
                          />
                        ) : null}
                        {t.outcome === "bounced" ? <ThreadActions threadId={t.id} recipient={prof.fullName} suggestion={null} linked={null} hideLinking canFindAddress /> : null}
                        {t.correctedEmail ? (
                          <p className="text-xs">
                            Their page now lists <span className="font-medium">{t.correctedEmail.email}</span>.
                          </p>
                        ) : null}
                      </div>
                    ))}
                    <Link href="/dashboard/professors/mailbox" className="text-xs underline underline-offset-4">
                      All imported mail
                    </Link>
                  </CardContent>
                </Card>
              ) : null}
              <Card>
                <CardHeader>
                  <CardTitle>Drafts</CardTitle>
                </CardHeader>
                <CardContent className="grid gap-2 text-sm">
                  {drafts.length ? (
                    <ul className="grid gap-2">
                      {drafts.map((d) => (
                        <li key={d.id}>
                          <Link href={`/dashboard/professors/${prof.id}/email?draft=${d.id}`} className="font-medium underline-offset-4 hover:underline">
                            {d.subject || "(no subject)"}
                          </Link>
                          <span className="block text-xs text-muted-foreground">
                            {DRAFT_PURPOSE_LABELS[d.purpose as DraftPurpose]} · {d.sentAt ? `sent ${formatDay(d.sentAt)}` : `edited ${formatDay(d.updatedAt)}`}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-muted-foreground">No drafts yet.</p>
                  )}
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle>Timeline</CardTitle>
                </CardHeader>
                <CardContent className="text-sm">
                  {events.length ? (
                    <ol className="grid gap-3">
                      {events.map((ev) => (
                        <li key={ev.id} className="grid gap-0.5 border-l-2 pl-3">
                          <span className="text-xs text-muted-foreground">{formatInstant(ev.at)}</span>
                          <EventText kind={ev.kind} payload={ev.payload as Record<string, unknown>} />
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="text-muted-foreground">Nothing yet. Sent emails, replies, status changes and notes appear here.</p>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        ) : (
          <p className="rounded-lg border p-6 text-center text-sm text-muted-foreground">Save this professor to track your outreach: status, follow-ups, notes and sent emails.</p>
        )
      ) : null}

      {view === "chat" ? <GatedEntityChat ctx={ctx} scope="professor" entityId={prof.id} /> : null}

      {view === "related" ? <LinkedPanel userId={ctx.user.id} type="professor" id={prof.id} /> : null}
      {view === "related" ? <Related userId={ctx.user.id} prof={prof} coauthors={[...new Set(works.flatMap((w) => w.coauthors))]} /> : null}
    </div>
  );
}

function EventText({ kind, payload }: { kind: string; payload: Record<string, unknown> }) {
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  if (kind === "status" && !payload.from) return <span>Saved to your list</span>;
  if (kind === "status") {
    const to = OUTREACH_STATUS_LABELS[s(payload.to) as OutreachStatus] ?? s(payload.to);
    return (
      <span>
        Status changed to <span className="font-medium">{to}</span>
        {payload.note ? `: ${s(payload.note)}` : ""}
      </span>
    );
  }
  const via = payload.source === "mailbox" ? " (from your mailbox)" : "";
  if (kind === "sent")
    return (
      <details>
        <summary className="cursor-pointer">
          Email sent to {s(payload.to)}
          {via}: <span className="font-medium">{s(payload.subject)}</span>
        </summary>
        <p className="mt-1 whitespace-pre-line text-muted-foreground">{s(payload.body)}</p>
      </details>
    );
  if (kind === "reply" && s(payload.summary).length > 200)
    return (
      <details>
        <summary className="cursor-pointer">
          Reply ({OUTREACH_STATUS_LABELS[s(payload.outcome) as OutreachStatus] ?? s(payload.outcome)}){via}
        </summary>
        <p className="mt-1 whitespace-pre-line text-muted-foreground">{s(payload.summary)}</p>
      </details>
    );
  if (kind === "reply" || kind === "bounce")
    return (
      <span>
        {kind === "bounce" ? "Bounced" : `Reply (${OUTREACH_STATUS_LABELS[s(payload.outcome) as OutreachStatus] ?? s(payload.outcome)})`}
        {via}
        {payload.summary ? `: ${s(payload.summary)}` : ""}
      </span>
    );
  if (kind === "draft") return <span>Draft created ({DRAFT_PURPOSE_LABELS[s(payload.purpose) as DraftPurpose] ?? "email"})</span>;
  return <span className="whitespace-pre-line">{s(payload.text)}</span>;
}

function Evidence({ prof }: { prof: Professor }) {
  if (!prof.sources.length) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Evidence</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="grid gap-2 text-sm">
          {prof.sources.slice(-15).map((s, i) => (
            <li key={i} className="border-l-2 pl-3">
              <q className="italic">{s.quote}</q>
              <span className="block text-xs text-muted-foreground">
                {s.field} ·{" "}
                <a href={s.url} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-4">
                  {safeHost(s.url)}
                </a>{" "}
                · checked {formatDay(new Date(s.checkedAt))}
              </span>
            </li>
          ))}
        </ul>
        {prof.affiliationHistory.length ? (
          <div className="mt-4 text-sm">
            <p className="font-medium">Earlier affiliations</p>
            <ul className="mt-1 grid gap-1 text-muted-foreground">
              {prof.affiliationHistory.map((a, i) => (
                <li key={i}>
                  {a.university}
                  {a.until ? ` (until ${a.until})` : ""}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

async function History({ id }: { id: string }) {
  const rows = await getProfessorHistory(id);
  if (!rows.length) return null;
  const show = (v: unknown) => (v === null || v === undefined ? "—" : typeof v === "string" ? v : JSON.stringify(v).slice(0, 120));
  return (
    <details className="rounded-xl border p-4 text-sm">
      <summary className="cursor-pointer font-medium">Change history ({rows.length})</summary>
      <ul className="mt-3 grid gap-2">
        {rows.map((h) => (
          <li key={h.id} className="text-muted-foreground">
            <span className="text-foreground">{h.field}</span>: {show(h.oldValue)} → {show(h.newValue)} · {formatDay(h.createdAt)}
            {h.source ? ` · ${h.source}` : ""}
          </li>
        ))}
      </ul>
    </details>
  );
}

async function Related({ userId, prof, coauthors }: { userId: string; prof: Professor; coauthors: string[] }) {
  const embed = await embedderFor(userId).catch(() => null);
  const model = embed ? await embed([]).then((r) => r?.model ?? null).catch(() => null) : null;
  const stored = model ? await getStoredEmbedding("professor", prof.id, model) : null;
  const { sameLab, coauthors: co, similar } = await relatedProfessors(userId, prof, coauthors, stored && model ? { model, vector: stored.vector } : null);
  const group = (title: string, rows: Professor[], empty: string) => (
    <section className="grid gap-2">
      <h2 className="font-medium">{title}</h2>
      {rows.length ? (
        <ul className="grid gap-1 text-sm">
          {rows.map((p) => (
            <li key={p.id}>
              <Link href={`/dashboard/professors/${p.id}`} className="font-medium underline-offset-4 hover:underline">
                {p.fullName}
              </Link>{" "}
              <span className="text-muted-foreground">· {p.university}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{empty}</p>
      )}
    </section>
  );
  return (
    <div className="grid gap-6">
      {group("Same lab", sameLab, prof.lab ? "No one else from this lab is in your catalog." : "No lab is recorded for this professor.")}
      {group("Co-authors in the catalog", co, coauthors.length ? "None of their co-authors are in the catalog yet." : "No publications are stored, so co-authors are unknown.")}
      {group(stored ? "Similar research (by meaning)" : "Similar research areas", similar, "No similar professors in the catalog yet.")}
    </div>
  );
}
