import { and, gt, gte, sql } from "drizzle-orm";
import Link from "next/link";
import { AuditTable } from "@/components/admin/audit-table";
import { AutoRefresh } from "@/components/admin/auto-refresh";
import { BarChart } from "@/components/admin/bar-chart";
import { FEED_TYPES, overviewStats, requestsPerFeature, signupsPerWeek, spendSeries } from "@/lib/admin/stats";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { startOfUtcDay } from "@/lib/ai/pricing";
import { parseAiSettings } from "@/lib/ai/settings";
import { platformMonthSpend } from "@/lib/ai/usage";
import { listAudit } from "@/lib/audit/query";
import { requireAdmin } from "@/lib/auth/guards";
import { db } from "@/lib/db";
import { aiUsage, apiKeys, sessions, users } from "@/lib/db/schema";
import { semanticConfigured } from "@/lib/embeddings";
import { jobsEnabled } from "@/lib/jobs/client";
import { headlessHealth } from "@/lib/net/headless";

export const metadata = { title: "Overview · Admin" };

function Kpi({ label, value, hint, href }: { label: string; value: React.ReactNode; hint?: string; href?: string }) {
  const body = (
    <>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
    </>
  );
  return href ? (
    <Link href={href} className="rounded-xl border p-4 hover:border-primary">
      {body}
    </Link>
  ) : (
    <div className="rounded-xl border p-4">{body}</div>
  );
}

export default async function AdminOverviewPage({ searchParams }: PageProps<"/dashboard/admin">) {
  const ctx = await requireAdmin({ next: "/dashboard/admin" });
  const sp = await searchParams;
  const feedType = FEED_TYPES.some(([v]) => v === sp.type) ? String(sp.type) : "";
  const feedUser = typeof sp.user === "string" ? sp.user.trim().slice(0, 120) : "";
  const now = new Date();
  const dayAgo = new Date(now.getTime() - 86_400_000);
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
  const ai = parseAiSettings(ctx.settings.ai);

  const [[userStats], [online], [today], [keyStats], spend, feed, browser, semantic] = await Promise.all([
    db
      .select({
        total: sql<number>`count(*)::int`,
        newWeek: sql<number>`count(*) filter (where ${users.createdAt} >= ${weekAgo})::int`,
        activeDay: sql<number>`count(*) filter (where ${users.lastActiveAt} >= ${dayAgo})::int`,
        restricted: sql<number>`count(*) filter (where ${users.status} <> 'active')::int`,
      })
      .from(users),
    db.select({ n: sql<number>`count(distinct ${sessions.userId})::int` }).from(sessions).where(and(gt(sessions.expiresAt, now), gte(sessions.lastSeenAt, new Date(now.getTime() - 15 * 60_000)))),
    db
      .select({
        requests: sql<number>`count(*)::int`,
        errors: sql<number>`count(*) filter (where ${aiUsage.status} = 'error')::int`,
      })
      .from(aiUsage)
      .where(gte(aiUsage.createdAt, startOfUtcDay(now))),
    db
      .select({
        user: sql<number>`count(*) filter (where ${apiKeys.ownerType} = 'user')::int`,
        platformActive: sql<number>`count(*) filter (where ${apiKeys.ownerType} = 'platform' and ${apiKeys.status} = 'active')::int`,
        failing: sql<number>`count(*) filter (where ${apiKeys.status} in ('invalid','quota_exceeded'))::int`,
      })
      .from(apiKeys),
    platformMonthSpend(now),
    listAudit({ action: feedType || undefined, q: feedUser || undefined }, { limit: 30 }),
    headlessHealth(),
    semanticConfigured(),
  ]);
  const [stats, spendData, perFeature, signups] = await Promise.all([overviewStats(now), spendSeries(now), requestsPerFeature(now), signupsPerWeek(now)]);

  return (
    <div className="grid gap-6">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Overview</h1>
        <p className="text-sm text-muted-foreground">Everything happening on {ctx.settings.siteName}.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Users" value={userStats?.total ?? 0} hint={`${userStats?.newWeek ?? 0} new this week · ${userStats?.restricted ?? 0} suspended or banned`} href="/dashboard/admin/users" />
        <Kpi label="Active" value={userStats?.activeDay ?? 0} hint={`in the last 24 hours · ${online?.n ?? 0} online now`} />
        <Kpi label="AI requests today" value={today?.requests ?? 0} hint={`${today?.errors ?? 0} failed`} href="/dashboard/admin/ai/usage" />
        <Kpi
          label="Platform AI spend this month"
          value={`$${spend.toFixed(2)}`}
          hint={ai.platformMonthlyBudgetUsd !== null ? `of $${ai.platformMonthlyBudgetUsd.toFixed(2)} budget` : "No budget set"}
          href="/dashboard/admin/ai/policy"
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Active (7 / 30 days)" value={`${stats.activeWeek} / ${stats.activeMonth}`} hint={`${stats.signups30} signups in 30 days`} />
        <Kpi label="Pending payments" value={stats.pendingPayments} href="/dashboard/admin/payments" />
        <Kpi label="Failed jobs (24 h)" value={stats.failedJobs24h} hint="Searches, documents, compiles, mailbox syncs" href="/dashboard/admin/system" />
        <Kpi label="Own-key share of AI requests" value={stats.byokShare === null ? "—" : `${stats.byokShare}%`} hint="last 30 days" />
        <Kpi label="Saved opportunities" value={stats.saved} />
        <Kpi label="Professors in catalog" value={stats.professors} href="/dashboard/admin/catalog?entity=professors" />
        <Kpi label="Projects" value={stats.projects} />
        <Kpi label="CVs compiled" value={stats.cvs} hint={`${stats.documents} documents uploaded`} />
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardContent className="pt-6">
            <BarChart title="Platform AI spend per day (30 days)" bars={spendData.perDay} format={(n) => `$${n.toFixed(2)}`} />
            {spendData.byProvider.length ? (
              <p className="mt-2 text-xs text-muted-foreground">By provider: {spendData.byProvider.map((p) => `${p.label} $${p.value.toFixed(2)}`).join(" · ")}</p>
            ) : null}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <BarChart title="AI requests per feature (30 days)" bars={perFeature} horizontal />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <BarChart title="Signups per week" bars={signups} />
          </CardContent>
        </Card>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Kpi label="Platform keys working" value={keyStats?.platformActive ?? 0} hint={keyStats?.platformActive ? undefined : "Add one so AI features work"} href="/dashboard/admin/ai/keys" />
        <Kpi label="User keys stored" value={keyStats?.user ?? 0} />
        <Kpi label="Keys failing" value={keyStats?.failing ?? 0} hint="Rejected by the provider or out of credit" />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Kpi
          label="Background jobs"
          value={jobsEnabled() ? "Inngest" : "In-process"}
          hint={jobsEnabled() ? "Durable runs and weekly re-checks are on" : "Runs work, but weekly re-checks need Inngest (see README)"}
        />
        <Kpi
          label="Browser worker"
          value={browser === "ok" ? "Running" : browser === "down" ? "Down" : "Not set up"}
          hint={browser === "ok" ? "Deep searches can read pages that need JavaScript" : "Pages that need JavaScript are skipped"}
        />
        <Kpi
          label="Semantic matching"
          value={semantic ? "On" : "Off"}
          hint={semantic ? "Professors are matched by meaning" : "Add an embedding model to match by meaning"}
          href="/dashboard/admin/ai/models"
        />
      </div>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Recent activity</h2>
          </CardTitle>
          <CardDescription>The latest recorded events across all accounts. Refreshes every 30 seconds.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          <AutoRefresh seconds={30} />
          <form className="flex flex-wrap items-end gap-2 text-sm">
            <label className="grid gap-1">
              Type
              <select name="type" defaultValue={feedType} className="h-9 rounded-md border bg-background px-2">
                {FEED_TYPES.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1">
              User
              <input name="user" defaultValue={feedUser} placeholder="email" className="h-9 rounded-md border bg-background px-2" />
            </label>
            <button type="submit" className={buttonVariants({ variant: "outline", size: "sm" })}>
              Filter
            </button>
          </form>
          <AuditTable rows={feed.rows} emptyText="No events recorded yet." />
          <Link href="/dashboard/admin/audit" className={buttonVariants({ variant: "outline", size: "sm" })}>
            Open the full audit log
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
