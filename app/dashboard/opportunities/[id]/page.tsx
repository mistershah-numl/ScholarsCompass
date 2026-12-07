import { CalendarPlus } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Countdown, OpenStateBadge, VerificationBadge, flag, formatInstant, money, place } from "@/components/opportunities/bits";
import { CopyContextButton } from "@/components/chat/copy-context";
import { GatedEntityChat } from "@/components/chat/chat-gate";
import { LinkedPanel } from "@/components/links/linked-panel";
import { DetailActions } from "@/components/opportunities/detail-actions";
import { TrackingPanel } from "@/components/opportunities/tracking-panel";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/guards";
import { profileLite } from "@/lib/discovery/opportunities";
import type { EvidenceSource } from "@/lib/db/schema";
import { applicationEventsFor, getHistory, getOpportunity, stateOf } from "@/lib/opportunities";
import { SUGGESTABLE_FIELDS } from "@/lib/opportunities/admin";
import {
  APPLICATION_ROUTE_LABELS,
  APPLICATION_STATUS_LABELS,
  FUNDING_TYPE_LABELS,
  LINK_STATUS_LABELS,
  OPP_DEGREE_LEVEL_LABELS,
  OPPORTUNITY_TYPE_LABELS,
  type ApplicationStatus,
  type OppDegreeLevel,
} from "@/lib/opportunities/constants";
import { nextDeadline } from "@/lib/opportunities/dates";
import { eligibility } from "@/lib/opportunities/fit";
import { getProfile } from "@/lib/profile";
import { countryName } from "@/lib/profile/reference";

export async function generateMetadata() {
  return { title: "Opportunity" };
}

const NOT_STATED = "Not stated on the official page";

export default async function OpportunityPage({ params }: PageProps<"/dashboard/opportunities/[id]">) {
  const { id } = await params;
  const ctx = await requireUser({ next: `/dashboard/opportunities/${id}` });
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const found = await getOpportunity(ctx.user.id, id);
  if (!found) notFound();
  const { opp, deadlines, saved } = found;
  const now = new Date();
  const [profile, history, events] = await Promise.all([getProfile(ctx.user.id), getHistory(id), saved ? applicationEventsFor(ctx.user.id, saved.id) : Promise.resolve([])]);
  const state = stateOf(opp, deadlines, now);
  const next = nextDeadline(
    deadlines.map((d) => d.dueAt),
    now,
  );
  const isOwnPrivate = opp.visibility === "private" && opp.createdBy === ctx.user.id;
  const eligibilityItems = eligibility(profileLite(profile), opp);
  const evidence = (re: RegExp) => opp.sources.filter((s) => re.test(s.field));

  const facts: { label: string; value: string | null; sources: EvidenceSource[] }[] = [
    { label: "Funding", value: opp.fundingType === "unknown" ? null : FUNDING_TYPE_LABELS[opp.fundingType], sources: evidence(/fund/i) },
    { label: "Stipend", value: money(opp.stipendAmount, opp.stipendCurrency, opp.stipendPeriod), sources: evidence(/stipend|salary|amount|value/i) },
    { label: "Tuition", value: money(opp.tuitionAmount, opp.tuitionCurrency, opp.tuitionPeriod), sources: evidence(/tuition/i) },
    { label: "Application fee", value: money(opp.applicationFee, opp.applicationFeeCurrency, null), sources: evidence(/fee/i) },
    { label: "Degree levels", value: opp.degreeLevels.map((l) => OPP_DEGREE_LEVEL_LABELS[l as OppDegreeLevel] ?? l).join(", ") || null, sources: evidence(/level|degree/i) },
    { label: "Fields and topics", value: opp.topics.join(", ") || null, sources: evidence(/topic|field|area/i) },
    { label: "Languages", value: opp.languages.join(", ") || null, sources: evidence(/language/i) },
    { label: "Opens", value: opp.opensAt ? formatInstant(opp.opensAt, opp.timezone) : opp.rolling ? "Rolling admission" : null, sources: evidence(/open|rolling/i) },
    { label: "Start terms", value: opp.startTerms.join(", ") || null, sources: evidence(/start|intake|term/i) },
    { label: "How to apply", value: opp.applicationRoute === "unknown" ? null : APPLICATION_ROUTE_LABELS[opp.applicationRoute], sources: evidence(/route|apply|portal/i) },
    { label: "Contact", value: opp.contactEmail, sources: evidence(/email|contact/i) },
    { label: "Required documents", value: opp.requiredDocuments.join(", ") || null, sources: evidence(/document/i) },
  ];

  return (
    <div className="grid gap-6">
      <div className="grid gap-3">
        <Link href={saved ? "/dashboard/applications" : "/dashboard/opportunities?tab=catalog"} className="text-sm text-muted-foreground underline-offset-4 hover:underline">
          ← {saved ? "Applications" : "Opportunities"}
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <OpenStateBadge state={state} />
          <VerificationBadge status={opp.verificationStatus} />
          {opp.visibility === "private" ? <Badge variant="outline">Added by you · private</Badge> : null}
          {opp.flagged ? <Badge variant="destructive">Reported, under review</Badge> : null}
          {saved ? <Badge variant="secondary">{APPLICATION_STATUS_LABELS[saved.status as ApplicationStatus]}</Badge> : null}
        </div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">{opp.title}</h1>
        <p className="text-muted-foreground">
          {[OPPORTUNITY_TYPE_LABELS[opp.type], [opp.department, opp.lab].filter(Boolean).join(", "), opp.institution ?? opp.provider, `${flag(opp.country)} ${place(opp.country, opp.city) ?? ""}`.trim()]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <Countdown when={next} now={now} />
        <DetailActions
          opportunityId={opp.id}
          saved={saved ? { id: saved.id, status: saved.status } : null}
          applyUrl={opp.portalUrl ?? opp.officialUrl}
          isOwnPrivate={isOwnPrivate}
          isCatalog={opp.visibility === "catalog"}
          editableFields={SUGGESTABLE_FIELDS}
        />
        <div className="flex flex-wrap gap-2">
          <CopyContextButton scope="opportunity" entityId={opp.id} />
          <Link href={`/dashboard/workspace?target=opportunity:${opp.id}`} className={buttonVariants({ variant: "outline" })}>
            Prepare application
          </Link>
        </div>
      </div>

      {opp.description ? <p className="max-w-3xl">{opp.description}</p> : null}

      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Overview</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-3 text-sm sm:grid-cols-[11rem_1fr]">
              {facts.map((f) => (
                <div key={f.label} className="contents">
                  <dt className="text-muted-foreground">{f.label}</dt>
                  <dd>
                    {f.value ?? <span className="text-muted-foreground">{NOT_STATED}</span>}
                    {f.value && f.sources.length ? <Evidence sources={f.sources} /> : null}
                  </dd>
                </div>
              ))}
              <dt className="text-muted-foreground">Official page</dt>
              <dd className="break-all">
                <a href={opp.officialUrl} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-4">
                  {opp.officialUrl}
                </a>
                <span className="block text-xs text-muted-foreground">
                  {LINK_STATUS_LABELS[opp.linkStatus]}
                  {opp.linkCheckedAt ? ` · checked ${formatInstant(opp.linkCheckedAt)}` : ""}
                </span>
              </dd>
            </dl>
            {opp.instructions ? (
              <div className="mt-4 grid gap-1">
                <h3 className="text-sm font-medium">Application instructions</h3>
                <blockquote className="border-l-2 pl-3 text-sm whitespace-pre-line">{opp.instructions}</blockquote>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <div className="grid content-start gap-6">
          <LinkedPanel userId={ctx.user.id} type="opportunity" id={opp.id} />
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Deadlines</h2>
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm">
              {deadlines.length === 0 ? <p className="text-muted-foreground">{opp.rolling ? "Rolling admission: no fixed deadline." : NOT_STATED}</p> : null}
              <ul className="grid gap-3">
                {deadlines.map((d) => (
                  <li key={d.id} className={d.dueAt < now ? "text-muted-foreground line-through" : ""}>
                    <span className="block font-medium">{d.label ?? "Deadline"}</span>
                    <span className="block">{formatInstant(d.dueAt, opp.timezone)}</span>
                    {d.sourceText ? <q className="block text-xs italic text-muted-foreground">{d.sourceText}</q> : null}
                    {d.dueAt >= now ? (
                      <a href={`/dashboard/opportunities/${opp.id}/calendar?deadline=${d.id}`} className="mt-1 inline-flex items-center gap-1 text-xs underline underline-offset-4">
                        <CalendarPlus className="size-3.5" aria-hidden="true" /> Add to calendar (.ics)
                      </a>
                    ) : null}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Eligibility check</h2>
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-2 text-sm">
              <p className="text-xs text-muted-foreground">Advisory only, from your profile. Always confirm on the official page.</p>
              <ul className="grid gap-2">
                {eligibilityItems.map((item) => (
                  <li key={item.key}>
                    <span className={item.status === "meets" ? "font-medium text-primary" : item.status === "not_met" ? "font-medium text-destructive" : "font-medium"}>
                      {item.status === "meets" ? "You appear to meet: " : item.status === "not_met" ? "You may not meet: " : "Unknown: "}
                    </span>
                    {item.requirement}
                    <span className="block text-xs text-muted-foreground">{item.detail}</span>
                  </li>
                ))}
              </ul>
              {opp.eligibilityScope === "list" && opp.eligibleCitizenships.length ? (
                <p className="text-xs text-muted-foreground">Eligible: {opp.eligibleCitizenships.map(countryName).join(", ")}</p>
              ) : null}
              {opp.eligibilityNotes ? <p className="text-xs">{opp.eligibilityNotes}</p> : null}
            </CardContent>
          </Card>
        </div>
      </div>

      {saved ? (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>My application</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <TrackingPanel
              savedId={saved.id}
              checklist={saved.checklist}
              defaults={{
                priority: saved.priority,
                personalDeadline: saved.personalDeadline ?? "",
                notes: saved.notes ?? "",
                applicationRef: saved.applicationRef ?? "",
                submittedAt: saved.submittedAt ?? "",
                decisionAt: saved.decisionAt ?? "",
                outcome: saved.outcome ?? "",
              }}
            />
            {events.length ? (
              <details className="mt-4 text-sm">
                <summary className="cursor-pointer text-muted-foreground">Activity ({events.length})</summary>
                <ul className="mt-2 grid gap-1">
                  {events.map((ev) => (
                    <li key={ev.id}>
                      <time className="text-muted-foreground">{formatInstant(ev.createdAt)}</time> · {describeEvent(ev.kind, ev.fromValue, ev.toValue)}
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {history.length ? (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>History</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="grid gap-1 text-sm">
              {history.map((h) => (
                <li key={h.id}>
                  <time className="text-muted-foreground">{formatInstant(h.createdAt)}</time> · {h.field} changed
                  {h.source ? (
                    /^https?:\/\//.test(h.source) ? (
                      <>
                        {" "}
                        (source:{" "}
                        <a href={h.source} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-4">
                          {new URL(h.source).hostname}
                        </a>
                        )
                      </>
                    ) : (
                      ` (${h.source})`
                    )
                  ) : null}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Ask about this opportunity</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <GatedEntityChat ctx={ctx} scope="opportunity" entityId={opp.id} />
        </CardContent>
      </Card>
    </div>
  );
}

function Evidence({ sources }: { sources: EvidenceSource[] }) {
  return (
    <details className="mt-0.5 text-xs">
      <summary className="cursor-pointer text-muted-foreground">Evidence</summary>
      <ul className="mt-1 grid gap-1">
        {sources.slice(0, 4).map((s, i) => (
          <li key={i} className="border-l-2 pl-2">
            <q className="italic">{s.quote}</q>{" "}
            <a href={s.url} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-4">
              source
            </a>{" "}
            · checked {new Date(s.checkedAt).toLocaleDateString("en-GB")}
          </li>
        ))}
      </ul>
    </details>
  );
}

function describeEvent(kind: string, from: string | null, to: string | null): string {
  const label = (s: string | null) => (s && s in APPLICATION_STATUS_LABELS ? APPLICATION_STATUS_LABELS[s as ApplicationStatus] : (s ?? ""));
  switch (kind) {
    case "saved":
      return "Saved";
    case "status":
      return `Moved from ${label(from)} to ${label(to)}`;
    case "priority":
      return `Priority ${from} → ${to}`;
    case "checklist":
      return `Checklist ${from} → ${to}`;
    case "interview":
      return `Interview scheduled for ${to ? formatInstant(new Date(to)) : ""}`;
    case "decision":
      return `Decision date set to ${to}`;
    case "archive":
      return "Archived";
    case "unarchive":
      return "Restored from archive";
    case "merged":
      return `Merged duplicate "${from}" into this record`;
    default:
      return kind;
  }
}
