import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireAdmin } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/format";
import { adminListOpportunities, listReports, mergeCandidates, type AdminCatalogView } from "@/lib/opportunities/admin";
import { LINK_STATUS_LABELS, OPPORTUNITY_TYPE_LABELS, PROBLEM_REASON_LABELS, VERIFICATION_LABELS, type ProblemReason } from "@/lib/opportunities/constants";
import { cn } from "@/lib/utils";
import { MergeForm, MergePairButton, RecordActions, ReportActions } from "./catalog-client";
import { ProfMerge, ProfQueue, ProfRecords } from "./prof-sections";

export const metadata = { title: "Catalog · Admin" };

const TABS = [
  ["queue", "Review queue"],
  ["records", "Records"],
  ["merge", "Duplicates"],
] as const;
const VIEWS: [AdminCatalogView, string][] = [
  ["all", "All catalog"],
  ["programs", "Programs"],
  ["scholarships", "Scholarships"],
  ["flagged", "Reported"],
  ["review", "Needs review"],
  ["private", "Users' private items"],
];

export default async function CatalogAdminPage({ searchParams }: PageProps<"/dashboard/admin/catalog">) {
  await requireAdmin({ next: "/dashboard/admin/catalog" });
  const sp = await searchParams;
  const tab = TABS.find(([k]) => k === sp.tab)?.[0] ?? "queue";
  const entity = sp.entity === "professors" ? "professors" : "opportunities";
  const status = sp.status === "resolved" || sp.status === "dismissed" ? sp.status : "open";
  return (
    <div className="grid gap-6">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Catalog</h1>
        <p className="text-sm text-muted-foreground">Shared opportunities and professors, user reports and suggestions, and duplicate merging. Every change is audited.</p>
      </div>
      <nav aria-label="Catalog type" className="flex gap-2 text-sm">
        {(
          [
            ["opportunities", "Opportunities"],
            ["professors", "Professors"],
          ] as const
        ).map(([k, label]) => (
          <Link
            key={k}
            href={`/dashboard/admin/catalog?entity=${k}&tab=${tab}`}
            aria-current={entity === k ? "page" : undefined}
            className={cn("rounded-md px-3 py-1.5", entity === k ? "bg-muted font-medium" : "text-muted-foreground hover:text-foreground")}
          >
            {label}
          </Link>
        ))}
      </nav>
      <nav aria-label="Catalog sections" className="flex gap-1 border-b">
        {TABS.map(([k, label]) => (
          <Link
            key={k}
            href={`/dashboard/admin/catalog?entity=${entity}&tab=${k}`}
            aria-current={tab === k ? "page" : undefined}
            className={cn("-mb-px border-b-2 px-3 py-2 text-sm", tab === k ? "border-primary font-medium" : "border-transparent text-muted-foreground hover:text-foreground")}
          >
            {label}
          </Link>
        ))}
      </nav>
      {entity === "professors" ? (
        <>
          {tab === "queue" ? <ProfQueue status={status} /> : null}
          {tab === "records" ? <ProfRecords sp={sp} /> : null}
          {tab === "merge" ? <ProfMerge /> : null}
        </>
      ) : (
        <>
          {tab === "queue" ? <Queue status={status} /> : null}
          {tab === "records" ? <Records sp={sp} /> : null}
          {tab === "merge" ? <Merge /> : null}
        </>
      )}
    </div>
  );
}

async function Queue({ status }: { status: "open" | "resolved" | "dismissed" }) {
  const reports = await listReports(status);
  return (
    <div className="grid gap-3">
      <div className="flex gap-2 text-sm">
        {(["open", "resolved", "dismissed"] as const).map((s) => (
          <Link key={s} href={`/dashboard/admin/catalog?tab=queue&status=${s}`} className={cn("rounded-full border px-3 py-1 capitalize", status === s ? "border-primary bg-primary/5" : "text-muted-foreground")}>
            {s}
          </Link>
        ))}
      </div>
      {reports.length === 0 ? (
        <p className="rounded-lg border p-6 text-center text-sm text-muted-foreground">{status === "open" ? "Nothing waiting for review." : `No ${status} reports.`}</p>
      ) : (
        <ul className="grid gap-2">
          {reports.map(({ report: r, title, userEmail, visibility }) => (
            <li key={r.id} className="grid gap-2 rounded-lg border p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={r.kind === "problem" ? "destructive" : "secondary"}>{r.kind === "problem" ? "Problem" : r.kind === "edit" ? "Suggested edit" : "Catalog suggestion"}</Badge>
                <Link href={`/dashboard/admin/catalog/${r.opportunityId}`} className="font-medium underline-offset-4 hover:underline">
                  {title}
                </Link>
                {visibility === "private" ? <Badge variant="outline">private</Badge> : null}
                <span className="text-xs text-muted-foreground">
                  {userEmail ?? "deleted user"} · {formatDateTime(r.createdAt)}
                </span>
              </div>
              {r.kind === "problem" ? (
                <p>
                  {PROBLEM_REASON_LABELS[r.reason as ProblemReason] ?? r.reason}
                  {r.note ? `: ${r.note}` : ""}
                </p>
              ) : null}
              {r.kind === "edit" ? (
                <p>
                  <span className="text-muted-foreground">{r.field}:</span> {r.value}{" "}
                  {r.sourceUrl ? (
                    <a href={r.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-4">
                      source
                    </a>
                  ) : null}
                </p>
              ) : null}
              {status === "open" ? <ReportActions reportId={r.id} kind={r.kind} opportunityId={r.opportunityId} /> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

async function Records({ sp }: { sp: Record<string, string | string[] | undefined> }) {
  const view = VIEWS.find(([v]) => v === sp.view)?.[0] ?? "all";
  const q = typeof sp.q === "string" ? sp.q.slice(0, 100) : "";
  const page = Math.max(1, Number.parseInt(typeof sp.page === "string" ? sp.page : "1", 10) || 1);
  const { rows, hasMore } = await adminListOpportunities(view, q, { limit: 50, offset: (page - 1) * 50 });
  const link = (extra: Record<string, string>) => `/dashboard/admin/catalog?${new URLSearchParams({ tab: "records", view, ...(q ? { q } : {}), ...extra })}`;
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {VIEWS.map(([v, label]) => (
          <Link key={v} href={`/dashboard/admin/catalog?tab=records&view=${v}`} className={cn("rounded-full border px-3 py-1", view === v ? "border-primary bg-primary/5" : "text-muted-foreground")}>
            {label}
          </Link>
        ))}
        <form className="ml-auto flex gap-2" role="search">
          <input type="hidden" name="tab" value="records" />
          <input type="hidden" name="view" value={view} />
          <label htmlFor="q" className="sr-only">
            Search records
          </label>
          <Input id="q" name="q" defaultValue={q} placeholder="Title, institution or link" className="w-64" />
          <button className={buttonVariants({ variant: "outline", size: "sm" })} type="submit">
            Search
          </button>
        </form>
      </div>
      {rows.length === 0 ? (
        <p className="rounded-lg border p-6 text-center text-sm text-muted-foreground">No records here. The catalog fills from verified discovery results and approved suggestions.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Record</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Verification</TableHead>
              <TableHead>Link</TableHead>
              <TableHead>Saves</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(({ opp, saves, ownerEmail }) => (
              <TableRow key={opp.id} className="align-top">
                <TableCell className="max-w-96">
                  <Link href={`/dashboard/admin/catalog/${opp.id}`} className="font-medium underline-offset-4 hover:underline">
                    {opp.title}
                  </Link>
                  <span className="block text-xs text-muted-foreground">
                    {opp.institution ?? opp.provider ?? ""} · {opp.createdVia}
                    {opp.visibility === "private" ? ` · by ${ownerEmail ?? "deleted user"}` : ""}
                  </span>
                  <code className="block text-[10px] text-muted-foreground">{opp.id}</code>
                </TableCell>
                <TableCell>{OPPORTUNITY_TYPE_LABELS[opp.type]}</TableCell>
                <TableCell>
                  {VERIFICATION_LABELS[opp.verificationStatus]}
                  {opp.flagged ? <Badge variant="destructive" className="ml-1">reported</Badge> : null}
                </TableCell>
                <TableCell className="text-xs">{LINK_STATUS_LABELS[opp.linkStatus]}</TableCell>
                <TableCell>{saves}</TableCell>
                <TableCell className="text-right">
                  <RecordActions id={opp.id} title={opp.title} saves={saves} isPrivate={opp.visibility === "private"} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {page > 1 || hasMore ? (
        <nav aria-label="Pagination" className="flex justify-end gap-2">
          {page > 1 ? (
            <Link className={buttonVariants({ variant: "outline", size: "sm" })} href={link({ page: String(page - 1) })}>
              Previous
            </Link>
          ) : null}
          {hasMore ? (
            <Link className={buttonVariants({ variant: "outline", size: "sm" })} href={link({ page: String(page + 1) })}>
              Next
            </Link>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}

async function Merge() {
  const pairs = await mergeCandidates();
  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted-foreground">
        Candidates are catalog records at the same institution whose titles are at least 60% similar. Merging keeps the first record and moves every save, report, personal deadline
        and history entry to it; the other record is retired, not deleted.
      </p>
      {pairs.length === 0 ? (
        <p className="rounded-lg border p-6 text-center text-sm text-muted-foreground">No likely duplicates found.</p>
      ) : (
        <ul className="grid gap-2">
          {pairs.map((p) => (
            <li key={`${p.aId}-${p.bId}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
              <span>
                <Link href={`/dashboard/admin/catalog/${p.aId}`} className="font-medium underline-offset-4 hover:underline">
                  {p.aTitle}
                </Link>{" "}
                ←{" "}
                <Link href={`/dashboard/admin/catalog/${p.bId}`} className="underline-offset-4 hover:underline">
                  {p.bTitle}
                </Link>
                <span className="block text-xs text-muted-foreground">
                  {p.institution ?? "No institution"} · {Math.round(p.score * 100)}% similar
                </span>
              </span>
              <MergePairButton keep={p.aId} remove={p.bId} />
            </li>
          ))}
        </ul>
      )}
      <section aria-labelledby="manual-merge" className="grid gap-2 rounded-lg border p-4">
        <h2 id="manual-merge" className="text-sm font-medium">
          Merge any two records
        </h2>
        <MergeForm />
      </section>
    </div>
  );
}
