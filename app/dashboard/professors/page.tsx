import { Download, Inbox, Plus } from "lucide-react";
import Link from "next/link";
import { ProfDiscoverPanel, type ClientProfRun } from "@/components/professors/discover-panel";
import { ProfessorList } from "@/components/professors/professor-list";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { featureAllowed, featureOffMessage } from "@/lib/access/features";
import { requireUser } from "@/lib/auth/guards";
import { profileLite } from "@/lib/discovery/opportunities";
import { latestProfessorRun, type ProfResult, type ProfRunReport } from "@/lib/discovery/professors";
import { embedderFor, ensureEmbedding, profileText } from "@/lib/embeddings";
import { defaultCv } from "@/lib/documents";
import { logger } from "@/lib/logger";
import { pendingSuggestionCount } from "@/lib/mailbox";
import { listProfessors, outreachCounts, type ProfessorFilters, type ProfessorSort } from "@/lib/professors";
import { ACTIVITY_LABELS, ACTIVITY_LEVELS, OUTREACH_TAB_LABELS, OUTREACH_TABS, PRIORITY_GRADES, type OutreachTab, type PriorityGrade } from "@/lib/professors/constants";
import { getProfile } from "@/lib/profile";
import { COUNTRY_OPTIONS, isCountryCode } from "@/lib/profile/reference";
import { cn } from "@/lib/utils";

export const metadata = { title: "Professors" };

type Tab = "discover" | OutreachTab | "catalog";
const TABS: Tab[] = ["discover", ...OUTREACH_TABS, "catalog"];
const PAGE_SIZE = 30;
const str = (v: string | string[] | undefined, max = 100) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export default async function ProfessorsPage({ searchParams }: PageProps<"/dashboard/professors">) {
  const ctx = await requireUser({ next: "/dashboard/professors" });
  const sp = await searchParams;
  const tab: Tab = (TABS as string[]).includes(str(sp.tab)) ? (str(sp.tab) as Tab) : "discover";
  const now = new Date();
  const [profile, counts, pendingMail] = await Promise.all([getProfile(ctx.user.id), outreachCounts(ctx.user.id, now), pendingSuggestionCount(ctx.user.id)]);

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-semibold tracking-tight">Professors</h1>
          <p className="text-sm text-muted-foreground">Supervisors whose current affiliation is confirmed on an official page, and your outreach to them.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/dashboard/professors/mailbox" className={buttonVariants({ variant: "outline" })}>
            <Inbox aria-hidden="true" /> Mailbox{pendingMail ? ` (${pendingMail} to confirm)` : ""}
          </Link>
          <a href="/dashboard/professors/export" download className={buttonVariants({ variant: "outline" })}>
            <Download aria-hidden="true" /> Export CSV
          </a>
          <Link href="/dashboard/professors/new" className={buttonVariants()}>
            <Plus aria-hidden="true" /> Add by hand
          </Link>
        </div>
      </div>
      {counts.followUpDue ? (
        <p className="rounded-lg border border-primary/40 bg-primary/5 p-3 text-sm">
          {counts.followUpDue} follow-up{counts.followUpDue === 1 ? " is" : "s are"} due.{" "}
          <Link href="/dashboard/professors?tab=contacted&sort=followup" className="underline underline-offset-4">
            See them
          </Link>
        </p>
      ) : null}
      <nav aria-label="Professor views" className="flex gap-1 overflow-x-auto border-b">
        {TABS.map((key) => (
          <Link
            key={key}
            href={`/dashboard/professors?tab=${key}`}
            aria-current={tab === key ? "page" : undefined}
            className={cn("-mb-px shrink-0 border-b-2 px-3 py-2 text-sm", tab === key ? "border-primary font-medium" : "border-transparent text-muted-foreground hover:text-foreground")}
          >
            {key === "discover" ? "Discover" : key === "catalog" ? "Catalog" : OUTREACH_TAB_LABELS[key]}
            {key !== "discover" && key !== "catalog" ? <span className="ml-1.5 text-xs text-muted-foreground">{counts[key]}</span> : null}
          </Link>
        ))}
      </nav>
      {tab === "discover" ? <Discover ctx={ctx} profile={profile} /> : <ListTab tab={tab} sp={sp} userId={ctx.user.id} profile={profile} now={now} />}
    </div>
  );
}

async function Discover({ ctx, profile }: { ctx: Awaited<ReturnType<typeof requireUser>>; profile: Awaited<ReturnType<typeof getProfile>> }) {
  const run = await latestProfessorRun(ctx.user.id);
  const allowed = featureAllowed(ctx.settings.featureFlags, "professor_finding", ctx.isAdmin);
  const blockedReason = !allowed
    ? featureOffMessage(ctx.settings.featureFlags, "professor_finding")
    : !profile.onboardedAt
      ? "Finish setting up your profile first: the search uses your research interests, topics and countries."
      : null;
  const clientRun: ClientProfRun | null = run
    ? {
        id: run.id,
        status: run.status,
        mode: run.mode,
        error: run.error,
        createdAt: run.createdAt.toISOString(),
        progress: run.progress as ClientProfRun["progress"],
        results: (run.results as ProfResult[]).map((r) => ({
          name: r.name,
          title: r.title,
          university: r.university,
          country: r.country,
          department: r.department,
          lab: r.lab,
          researchAreas: r.researchAreas,
          summary: r.summary,
          emails: r.emails,
          recruiting: r.recruiting,
          movedFrom: r.movedFrom,
          activity: r.activity,
          recentCount: r.recentCount,
          doNotEmail: r.doNotEmail,
          profileUrl: r.profileUrl,
          sources: r.sources,
          fit: { grade: r.fit.grade, score: r.fit.score, why: r.fit.why },
          works: r.works.slice(0, 5).map((w) => ({ title: w.title, year: w.year, url: w.url })),
          existingId: r.existingId,
          savedId: r.savedId,
          dismissed: r.dismissed,
        })),
        skipped: ((run.report as Partial<ProfRunReport>).skipped ?? []) as ClientProfRun["skipped"],
      }
    : null;
  return (
    <>
      {blockedReason && !profile.onboardedAt ? (
        <Link href="/onboarding" className={buttonVariants({ className: "w-fit" })}>
          Finish my profile
        </Link>
      ) : null}
      <ProfDiscoverPanel defaults={{ mode: "quick", hint: "", countries: profile.targetCountries, topics: profile.topics, recruitingOnly: false }} run={clientRun} blockedReason={blockedReason} />
      {!run && !blockedReason ? (
        <p className="text-sm text-muted-foreground">
          Nothing has been searched yet. The search reads official faculty and lab pages, confirms each person&apos;s current university, checks scholarly records for
          recent work and moves, and leaves out anyone you have already contacted. Save the ones you want; they go to To contact.
        </p>
      ) : null}
    </>
  );
}

async function userSemantic(userId: string, profile: Awaited<ReturnType<typeof getProfile>>) {
  try {
    const embed = await embedderFor(userId);
    if (!embed) return null;
    return await ensureEmbedding(embed, "profile", userId, profileText(profile, (await defaultCv(userId))?.text));
  } catch (error) {
    logger.warn({ err: error }, "profile embedding failed; using keyword match");
    return null;
  }
}

async function ListTab({
  tab,
  sp,
  userId,
  profile,
  now,
}: {
  tab: OutreachTab | "catalog";
  sp: Record<string, string | string[] | undefined>;
  userId: string;
  profile: Awaited<ReturnType<typeof getProfile>>;
  now: Date;
}) {
  const country = str(sp.country, 2).toUpperCase();
  const activity = str(sp.activity);
  const priority = str(sp.priority);
  const filters: ProfessorFilters = {
    q: str(sp.q),
    country: isCountryCode(country) ? country : "",
    university: str(sp.university),
    topic: str(sp.topic),
    recruiting: str(sp.recruiting) === "1",
    emailVerified: str(sp.email) === "1",
    activity: (ACTIVITY_LEVELS as readonly string[]).includes(activity) ? activity : "",
    priority: (PRIORITY_GRADES as readonly string[]).includes(priority) ? (priority as PriorityGrade) : undefined,
    mine: str(sp.mine) === "1",
    ...(tab === "catalog" ? { saved: str(sp.saved) === "unsaved" ? ("unsaved" as const) : undefined } : { tab }),
  };
  const sortParam = str(sp.sort);
  const sort: ProfessorSort =
    (["match", "recent", "recruiting", "followup", "contacted", "newest"] as const).find((s) => s === sortParam) ?? (tab === "contacted" ? "followup" : tab === "catalog" ? "match" : "newest");
  const semantic = sort === "match" ? await userSemantic(userId, profile) : null;
  const page = Math.max(1, Number.parseInt(str(sp.page), 10) || 1);
  const { rows, hasMore } = await listProfessors(userId, filters, { sort, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE, now, profile: profileLite(profile), semantic });
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    if (k === "page") continue;
    for (const x of Array.isArray(v) ? v : v ? [v] : []) params.append(k, x);
  }
  const href = (extra: Record<string, string>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(extra)) p.set(k, v);
    return `/dashboard/professors?${p}`;
  };
  const anyFilter = Boolean(filters.q || filters.country || filters.university || filters.topic || filters.recruiting || filters.emailVerified || filters.activity || filters.priority || filters.mine);

  return (
    <div className="grid gap-4">
      <form className="grid gap-3 rounded-xl border p-4" role="search" aria-label="Filter professors">
        <input type="hidden" name="tab" value={tab} />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Filter id="q" label="Search">
            <Input id="q" name="q" defaultValue={filters.q} placeholder="Name, university or area" />
          </Filter>
          <Filter id="topic" label="Research topic">
            <Input id="topic" name="topic" defaultValue={filters.topic} placeholder="e.g. graph neural networks" />
          </Filter>
          <Filter id="university" label="University">
            <Input id="university" name="university" defaultValue={filters.university} />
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
          <Filter id="activity" label="Activity">
            <NativeSelect id="activity" name="activity" defaultValue={filters.activity}>
              <option value="">Any</option>
              {ACTIVITY_LEVELS.map((a) => (
                <option key={a} value={a}>
                  {ACTIVITY_LABELS[a]}
                </option>
              ))}
            </NativeSelect>
          </Filter>
          {tab !== "catalog" ? (
            <Filter id="priority" label="Priority">
              <NativeSelect id="priority" name="priority" defaultValue={priority}>
                <option value="">Any</option>
                {PRIORITY_GRADES.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </NativeSelect>
            </Filter>
          ) : (
            <Filter id="saved" label="Saved">
              <NativeSelect id="saved" name="saved" defaultValue={str(sp.saved)}>
                <option value="">Saved or not</option>
                <option value="unsaved">Not saved yet</option>
              </NativeSelect>
            </Filter>
          )}
          <Filter id="sort" label="Sort by">
            <NativeSelect id="sort" name="sort" defaultValue={sort}>
              <option value="match">Best match</option>
              <option value="recent">Most recent papers</option>
              <option value="recruiting">Taking students first</option>
              {tab !== "catalog" ? <option value="followup">Follow-up date</option> : null}
              {tab !== "catalog" ? <option value="contacted">Last contacted</option> : null}
              <option value="newest">Recently updated</option>
            </NativeSelect>
          </Filter>
        </div>
        <fieldset className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
          <legend className="sr-only">More filters</legend>
          <label className="flex items-center gap-2">
            <input type="checkbox" name="recruiting" value="1" defaultChecked={filters.recruiting} className="accent-[var(--primary)]" />
            Taking students
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" name="email" value="1" defaultChecked={filters.emailVerified} className="accent-[var(--primary)]" />
            Has a verified email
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
            <Link href={`/dashboard/professors?tab=${tab}`} className={buttonVariants({ size: "sm", variant: "ghost" })}>
              Clear
            </Link>
          ) : null}
        </div>
        {sort === "match" ? (
          <p className="text-xs text-muted-foreground">
            {semantic
              ? "Best match combines meaning-based similarity to your profile with topic overlap and recruiting signals."
              : "Best match uses topic overlap with your profile. Semantic matching is off because no embedding model is configured on this site."}
          </p>
        ) : null}
      </form>

      {rows.length === 0 ? (
        <p className="rounded-lg border p-6 text-center text-sm text-muted-foreground">
          {anyFilter
            ? "Nothing matches these filters."
            : tab === "catalog"
              ? "The catalog is empty. It fills up as people run professor searches and save verified results; nothing is pre-loaded."
              : tab === "to_contact"
                ? "No one to contact yet. Save professors from Discover or the Catalog, or add one by hand."
                : tab === "contacted"
                  ? "No one here yet. When you mark an email as sent, the professor moves here and a follow-up date is set."
                  : tab === "replied"
                    ? "No replies recorded yet."
                    : "Nothing closed yet. Declined, bounced, no-response and archived contacts land here."}
        </p>
      ) : (
        <ProfessorList rows={rows} now={now} />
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
