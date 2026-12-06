import { LayoutGrid, Plus, Rows3 } from "lucide-react";
import { cookies } from "next/headers";
import Link from "next/link";
import { DiscoverPanel, type ClientRun } from "@/components/opportunities/discover-panel";
import { OpportunityList } from "@/components/opportunities/opportunity-list";
import { ViewCookie } from "@/components/opportunities/view-cookie";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { featureAllowed, featureOffMessage } from "@/lib/access/features";
import { requireUser } from "@/lib/auth/guards";
import { latestRun, profileLite, type RunReport, type StoredResult } from "@/lib/discovery/opportunities";
import { listOpportunities, type CatalogFilters, type CatalogSort } from "@/lib/opportunities";
import {
  FUNDING_TYPES,
  FUNDING_TYPE_LABELS,
  OPEN_STATES,
  OPEN_STATE_LABELS,
  OPP_DEGREE_LEVELS,
  OPP_DEGREE_LEVEL_LABELS,
  OPPORTUNITY_TYPES,
  OPPORTUNITY_TYPE_LABELS,
  VERIFICATION_LABELS,
  VERIFICATION_STATUSES,
  type OpenState,
} from "@/lib/opportunities/constants";
import { getProfile } from "@/lib/profile";
import { COUNTRY_OPTIONS, isCountryCode } from "@/lib/profile/reference";
import { cn } from "@/lib/utils";

export const metadata = { title: "Opportunities" };

const TABS = [
  ["discover", "Discover"],
  ["catalog", "Catalog"],
  ["saved", "Saved"],
] as const;
type Tab = (typeof TABS)[number][0];
const PAGE_SIZE = 30;

const str = (v: string | string[] | undefined, max = 100) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const date = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00Z`) : null);

export default async function OpportunitiesPage({ searchParams }: PageProps<"/dashboard/opportunities">) {
  const ctx = await requireUser({ next: "/dashboard/opportunities" });
  const sp = await searchParams;
  const tab: Tab = (TABS.map((t) => t[0]) as string[]).includes(str(sp.tab)) ? (str(sp.tab) as Tab) : "discover";
  const [profile, cookieStore] = await Promise.all([getProfile(ctx.user.id), cookies()]);
  const now = new Date();
  const viewParam = str(sp.view);
  const view: "cards" | "table" = viewParam === "table" || viewParam === "cards" ? viewParam : cookieStore.get("sc_opp_view")?.value === "table" ? "table" : "cards";

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-semibold tracking-tight">Opportunities</h1>
          <p className="text-sm text-muted-foreground">Programs, scholarships and funded positions, each backed by quotes from its official page.</p>
        </div>
        <div className="flex gap-2">
          <Link href="/dashboard/applications" className={buttonVariants({ variant: "outline" })}>
            Application board
          </Link>
          <Link href="/dashboard/opportunities/new" className={buttonVariants()}>
            <Plus aria-hidden="true" /> Add by hand
          </Link>
        </div>
      </div>
      <nav aria-label="Opportunity views" className="flex gap-1 border-b">
        {TABS.map(([key, label]) => (
          <Link
            key={key}
            href={`/dashboard/opportunities?tab=${key}`}
            aria-current={tab === key ? "page" : undefined}
            className={cn("-mb-px border-b-2 px-3 py-2 text-sm", tab === key ? "border-primary font-medium" : "border-transparent text-muted-foreground hover:text-foreground")}
          >
            {label}
          </Link>
        ))}
      </nav>
      {tab === "discover" ? <Discover ctx={ctx} profile={profile} now={now} /> : <ListTab tab={tab} sp={sp} userId={ctx.user.id} profile={profile} view={view} viewParam={viewParam} now={now} />}
    </div>
  );
}

async function Discover({ ctx, profile, now }: { ctx: Awaited<ReturnType<typeof requireUser>>; profile: Awaited<ReturnType<typeof getProfile>>; now: Date }) {
  const run = await latestRun(ctx.user.id);
  const allowed = featureAllowed(ctx.settings.featureFlags, "discovery", ctx.isAdmin);
  const blockedReason = !allowed
    ? featureOffMessage(ctx.settings.featureFlags, "discovery")
    : !profile.onboardedAt
      ? "Finish setting up your profile first: discovery searches for your goals, topics and countries."
      : null;
  const clientRun: ClientRun | null = run
    ? {
        id: run.id,
        status: run.status,
        mode: run.mode,
        error: run.error,
        createdAt: run.createdAt.toISOString(),
        progress: run.progress as ClientRun["progress"],
        results: (run.results as StoredResult[]).map((r) => ({
          title: r.title,
          type: r.type,
          institution: r.institution,
          country: r.country,
          city: r.city,
          summary: r.summary,
          fundingType: r.fundingType,
          stipend: r.stipend,
          openState: r.openState,
          nextDeadline: r.nextDeadline,
          sourceUrl: r.sourceUrl,
          sources: r.sources,
          fit: r.fit,
          existingId: r.existingId,
          savedId: r.savedId,
          dismissed: r.dismissed,
        })),
        skipped: ((run.report as Partial<RunReport>).skipped ?? []) as ClientRun["skipped"],
      }
    : null;
  return (
    <>
      {blockedReason && !profile.onboardedAt ? (
        <Link href="/onboarding" className={buttonVariants({ className: "w-fit" })}>
          Finish my profile
        </Link>
      ) : null}
      <DiscoverPanel
        defaults={{ mode: "quick", hint: "", countries: profile.targetCountries, topics: profile.topics, types: [] }}
        run={clientRun}
        blockedReason={blockedReason}
        nowIso={now.toISOString()}
      />
      {!run && !blockedReason ? (
        <p className="text-sm text-muted-foreground">
          Nothing has been searched yet. Discovery reads official university and funder pages, keeps only what they literally say, and shows only opportunities with
          open dates. Results appear here; save the ones you want to track.
        </p>
      ) : null}
    </>
  );
}

async function ListTab({
  tab,
  sp,
  userId,
  profile,
  view,
  viewParam,
  now,
}: {
  tab: "catalog" | "saved";
  sp: Record<string, string | string[] | undefined>;
  userId: string;
  profile: Awaited<ReturnType<typeof getProfile>>;
  view: "cards" | "table";
  viewParam: string;
  now: Date;
}) {
  const country = str(sp.country, 2).toUpperCase();
  const states = (Array.isArray(sp.state) ? sp.state : sp.state ? [sp.state] : []).filter((s): s is OpenState => (OPEN_STATES as readonly string[]).includes(s));
  const type = str(sp.type);
  const filters: CatalogFilters = {
    q: str(sp.q),
    types: (OPPORTUNITY_TYPES as readonly string[]).includes(type) ? [type] : [],
    country: isCountryCode(country) ? country : "",
    degreeLevel: (OPP_DEGREE_LEVELS as readonly string[]).includes(str(sp.level)) ? str(sp.level) : "",
    topic: str(sp.topic),
    funding: (FUNDING_TYPES as readonly string[]).includes(str(sp.funding)) ? str(sp.funding) : "",
    states,
    deadlineFrom: date(str(sp.from)),
    deadlineTo: date(str(sp.to)),
    verification: (VERIFICATION_STATUSES as readonly string[]).includes(str(sp.verify)) ? str(sp.verify) : "",
    saved: tab === "saved" ? "saved" : str(sp.saved) === "unsaved" ? "unsaved" : "",
    mine: str(sp.mine) === "1",
    minStipend: Number(str(sp.stipend)) > 0 ? Number(str(sp.stipend)) : null,
    eligibleFor: str(sp.eligible) === "1" ? { citizenships: profile.citizenships } : null,
  };
  const sortParam = str(sp.sort);
  const sort: CatalogSort = (["fit", "deadline", "newest", "checked", "stipend"] as const).find((s) => s === sortParam) ?? "deadline";
  const page = Math.max(1, Number.parseInt(str(sp.page), 10) || 1);
  const { rows, hasMore } = await listOpportunities(userId, filters, {
    sort,
    limit: PAGE_SIZE,
    offset: (page - 1) * PAGE_SIZE,
    now,
    profile: profileLite(profile),
  });
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    if (k === "page" || k === "view") continue;
    for (const x of Array.isArray(v) ? v : v ? [v] : []) params.append(k, x);
  }
  const href = (extra: Record<string, string>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(extra)) p.set(k, v);
    return `/dashboard/opportunities?${p}`;
  };
  const anyFilter = Boolean(filters.q || filters.types?.length || filters.country || filters.degreeLevel || filters.topic || filters.funding || states.length || filters.deadlineFrom || filters.deadlineTo || filters.verification || filters.mine || filters.minStipend || filters.eligibleFor);

  return (
    <div className="grid gap-4">
      <ViewCookie view={viewParam === "table" || viewParam === "cards" ? viewParam : null} />
      <form className="grid gap-3 rounded-xl border p-4" role="search" aria-label="Filter opportunities">
        <input type="hidden" name="tab" value={tab} />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Filter id="q" label="Search">
            <Input id="q" name="q" defaultValue={filters.q} placeholder="Title or institution" />
          </Filter>
          <Filter id="topic" label="Field or topic">
            <Input id="topic" name="topic" defaultValue={filters.topic} placeholder="e.g. IoT security" />
          </Filter>
          <Filter id="type" label="Type">
            <NativeSelect id="type" name="type" defaultValue={type}>
              <option value="">Any type</option>
              {OPPORTUNITY_TYPES.map((t) => (
                <option key={t} value={t}>
                  {OPPORTUNITY_TYPE_LABELS[t]}
                </option>
              ))}
            </NativeSelect>
          </Filter>
          <Filter id="country" label="Country">
            <NativeSelect id="country" name="country" defaultValue={filters.country}>
              <option value="">Any country</option>
              {COUNTRY_OPTIONS.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </NativeSelect>
          </Filter>
          <Filter id="level" label="Degree level">
            <NativeSelect id="level" name="level" defaultValue={filters.degreeLevel}>
              <option value="">Any level</option>
              {OPP_DEGREE_LEVELS.filter((l) => l !== "any").map((l) => (
                <option key={l} value={l}>
                  {OPP_DEGREE_LEVEL_LABELS[l]}
                </option>
              ))}
            </NativeSelect>
          </Filter>
          <Filter id="funding" label="Funding">
            <NativeSelect id="funding" name="funding" defaultValue={filters.funding}>
              <option value="">Any funding</option>
              {FUNDING_TYPES.map((f) => (
                <option key={f} value={f}>
                  {FUNDING_TYPE_LABELS[f]}
                </option>
              ))}
            </NativeSelect>
          </Filter>
          <Filter id="from" label="Deadline from">
            <Input id="from" name="from" type="date" defaultValue={str(sp.from)} />
          </Filter>
          <Filter id="to" label="Deadline until">
            <Input id="to" name="to" type="date" defaultValue={str(sp.to)} />
          </Filter>
          <Filter id="stipend" label="Minimum stipend">
            <Input id="stipend" name="stipend" type="number" min={0} step={500} defaultValue={filters.minStipend ?? ""} />
          </Filter>
          <Filter id="verify" label="Verification">
            <NativeSelect id="verify" name="verify" defaultValue={filters.verification}>
              <option value="">Any</option>
              {VERIFICATION_STATUSES.map((v) => (
                <option key={v} value={v}>
                  {VERIFICATION_LABELS[v]}
                </option>
              ))}
            </NativeSelect>
          </Filter>
          <Filter id="sort" label="Sort by">
            <NativeSelect id="sort" name="sort" defaultValue={sort}>
              <option value="deadline">Nearest deadline</option>
              <option value="fit">Best fit (topic overlap)</option>
              <option value="newest">Newest</option>
              <option value="checked">Recently checked</option>
              <option value="stipend">Stipend, high to low</option>
            </NativeSelect>
          </Filter>
          {tab === "catalog" ? (
            <Filter id="saved" label="Saved">
              <NativeSelect id="saved" name="saved" defaultValue={filters.saved ?? ""}>
                <option value="">Saved or not</option>
                <option value="unsaved">Not saved yet</option>
              </NativeSelect>
            </Filter>
          ) : null}
        </div>
        <fieldset className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
          <legend className="sr-only">Open state</legend>
          {OPEN_STATES.map((s) => (
            <label key={s} className="flex items-center gap-2">
              <input type="checkbox" name="state" value={s} defaultChecked={states.includes(s)} className="accent-[var(--primary)]" />
              {OPEN_STATE_LABELS[s]}
            </label>
          ))}
          <label className="flex items-center gap-2">
            <input type="checkbox" name="eligible" value="1" defaultChecked={Boolean(filters.eligibleFor)} className="accent-[var(--primary)]" />
            Matches my citizenship
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" name="mine" value="1" defaultChecked={filters.mine} className="accent-[var(--primary)]" />
            Added by me
          </label>
        </fieldset>
        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" className={buttonVariants({ size: "sm" })}>
            Apply filters
          </button>
          {anyFilter ? (
            <Link href={`/dashboard/opportunities?tab=${tab}`} className={buttonVariants({ size: "sm", variant: "ghost" })}>
              Clear
            </Link>
          ) : null}
          <span className="ml-auto flex gap-1" role="group" aria-label="Layout">
            <Link href={href({ view: "cards" })} aria-current={view === "cards" ? "true" : undefined} className={buttonVariants({ size: "icon-sm", variant: view === "cards" ? "secondary" : "ghost" })} aria-label="Cards">
              <LayoutGrid aria-hidden="true" />
            </Link>
            <Link href={href({ view: "table" })} aria-current={view === "table" ? "true" : undefined} className={buttonVariants({ size: "icon-sm", variant: view === "table" ? "secondary" : "ghost" })} aria-label="Table">
              <Rows3 aria-hidden="true" />
            </Link>
          </span>
        </div>
        {sort === "fit" ? <p className="text-xs text-muted-foreground">Best fit uses topic, country, level and funding overlap with your profile (semantic matching is not turned on yet).</p> : null}
      </form>

      {rows.length === 0 ? (
        <p className="rounded-lg border p-6 text-center text-sm text-muted-foreground">
          {anyFilter
            ? "Nothing matches these filters."
            : tab === "saved"
              ? "You haven't saved anything yet. Save results from Discover or the Catalog, or add one by hand."
              : "The catalog is empty. It fills up as people run discovery and save verified results; nothing is pre-loaded."}
        </p>
      ) : (
        <OpportunityList rows={rows} view={view} now={now} />
      )}
      {page > 1 || hasMore ? (
        <nav aria-label="Pagination" className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">Page {page}</span>
          <div className="flex gap-2">
            {page > 1 ? (
              <Link className={buttonVariants({ variant: "outline", size: "sm" })} href={href({ page: String(page - 1) })}>
                Previous
              </Link>
            ) : null}
            {hasMore ? (
              <Link className={buttonVariants({ variant: "outline", size: "sm" })} href={href({ page: String(page + 1) })}>
                Next
              </Link>
            ) : null}
          </div>
        </nav>
      ) : null}
    </div>
  );
}

function Filter({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1">
      <label htmlFor={id} className="text-xs font-medium text-muted-foreground">
        {label}
      </label>
      {children}
    </div>
  );
}
