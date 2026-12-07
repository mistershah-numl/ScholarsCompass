import Link from "next/link";
import { UsageTable } from "@/components/ai/usage-table";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import { AI_FEATURES, AI_FEATURE_LABELS, KEY_SOURCES, type KeySource } from "@/lib/ai/constants";
import { parseAiSettings } from "@/lib/ai/settings";
import { listUsage, platformMonthSpend } from "@/lib/ai/usage";
import { requireAdmin } from "@/lib/auth/guards";
import { chatRatingSummary } from "@/lib/chat";

export const metadata = { title: "AI usage · Admin" };

const PAGE = 50;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function AiUsagePage({ searchParams }: PageProps<"/dashboard/admin/ai/usage">) {
  const ctx = await requireAdmin({ next: "/dashboard/admin/ai/usage" });
  const sp = await searchParams;
  const source = one(sp.source);
  const status = one(sp.status);
  const feature = one(sp.feature);
  const page = Math.max(1, Number.parseInt(one(sp.page) || "1", 10) || 1);
  const filter = {
    keySource: (KEY_SOURCES as readonly string[]).includes(source) ? (source as KeySource) : undefined,
    status: status === "ok" || status === "error" ? status : undefined,
    feature: feature === "search" || (AI_FEATURES as readonly string[]).includes(feature) ? feature : undefined,
  } as const;
  const [usage, spend] = await Promise.all([listUsage(filter, { limit: PAGE, offset: (page - 1) * PAGE }), platformMonthSpend()]);
  const budget = parseAiSettings(ctx.settings.ai).platformMonthlyBudgetUsd;
  const pages = Math.max(1, Math.ceil(usage.total / PAGE));
  const href = (p: number) => {
    const q = new URLSearchParams();
    if (filter.keySource) q.set("source", filter.keySource);
    if (filter.status) q.set("status", filter.status);
    if (filter.feature) q.set("feature", filter.feature);
    q.set("page", String(p));
    return `/dashboard/admin/ai/usage?${q}`;
  };

  return (
    <div className="grid gap-6">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Usage</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Platform spend this month: <strong>${spend.toFixed(2)}</strong>
          {budget !== null ? <> of ${budget.toFixed(2)}</> : " (no budget set)"}. Costs are estimates from token counts and your price list.
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Requests</h2>
          </CardTitle>
          <CardDescription>{usage.total} matching requests.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <form method="get" className="flex flex-wrap items-end gap-3">
            <label className="grid gap-1 text-sm">
              Paid by
              <NativeSelect name="source" defaultValue={filter.keySource ?? ""}>
                <option value="">Anyone</option>
                <option value="platform">Platform key</option>
                <option value="user">User&apos;s own key</option>
              </NativeSelect>
            </label>
            <label className="grid gap-1 text-sm">
              Status
              <NativeSelect name="status" defaultValue={filter.status ?? ""}>
                <option value="">Any</option>
                <option value="ok">Succeeded</option>
                <option value="error">Failed</option>
              </NativeSelect>
            </label>
            <label className="grid gap-1 text-sm">
              Feature
              <NativeSelect name="feature" defaultValue={filter.feature ?? ""}>
                <option value="">All</option>
                {AI_FEATURES.map((f) => (
                  <option key={f} value={f}>
                    {AI_FEATURE_LABELS[f]}
                  </option>
                ))}
                <option value="search">Web search</option>
              </NativeSelect>
            </label>
            <button type="submit" className={buttonVariants({ variant: "outline" })}>
              Filter
            </button>
          </form>
          <UsageTable rows={usage.rows} showUser emptyText="No AI requests match. Requests appear here once AI features are used." />
          {pages > 1 ? (
            <nav aria-label="Pages" className="flex items-center gap-3 text-sm">
              {page > 1 ? <Link className={buttonVariants({ variant: "outline", size: "sm" })} href={href(page - 1)}>Previous</Link> : null}
              <span>
                Page {page} of {pages}
              </span>
              {page < pages ? <Link className={buttonVariants({ variant: "outline", size: "sm" })} href={href(page + 1)}>Next</Link> : null}
            </nav>
          ) : null}
        </CardContent>
      </Card>
      <ChatFeedback />
    </div>
  );
}

/** SPEC §H.4: thumbs up/down on chat answers, per chat type and model, last 30 days. No message text. */
async function ChatFeedback() {
  const since = new Date();
  since.setUTCDate(since.getUTCDate() - 30);
  const rows = await chatRatingSummary(since);
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Chat feedback (30 days)</h2>
        </CardTitle>
        <CardDescription>Ratings users gave to chat and Coach answers. Message text is not shown.</CardDescription>
      </CardHeader>
      <CardContent>
        {rows.length ? (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th className="py-1 font-medium">Chat</th>
                <th className="py-1 font-medium">Model</th>
                <th className="py-1 font-medium">Answers</th>
                <th className="py-1 font-medium">Good</th>
                <th className="py-1 font-medium">Bad</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.scope}-${r.model}`} className="border-t">
                  <td className="py-1">{r.scope}</td>
                  <td className="py-1">{r.model ?? "—"}</td>
                  <td className="py-1">{r.answers}</td>
                  <td className="py-1">{r.up}</td>
                  <td className="py-1">{r.down}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="text-sm text-muted-foreground">No chat answers in the last 30 days.</p>
        )}
      </CardContent>
    </Card>
  );
}
