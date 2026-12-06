import { and, gt, gte, sql } from "drizzle-orm";
import Link from "next/link";
import { AuditTable } from "@/components/admin/audit-table";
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

export default async function AdminOverviewPage() {
  const ctx = await requireAdmin({ next: "/dashboard/admin" });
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
    listAudit({}, { limit: 25 }),
    headlessHealth(),
    semanticConfigured(),
  ]);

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
          <CardDescription>The latest recorded events across all accounts.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          <AuditTable rows={feed.rows} emptyText="No events recorded yet." />
          <Link href="/dashboard/admin/audit" className={buttonVariants({ variant: "outline", size: "sm" })}>
            Open the full audit log
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
