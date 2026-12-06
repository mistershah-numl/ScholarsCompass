import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime } from "@/lib/format";
import { LINK_STATUS_LABELS } from "@/lib/opportunities/constants";
import { adminListProfessors, listProfReports, profMergeCandidates, type AdminProfView } from "@/lib/professors/admin";
import { PROF_REPORT_REASON_LABELS, type ProfReportReason } from "@/lib/professors/constants";
import { cn } from "@/lib/utils";
import { MergeForm, MergePairButton, RecordActions, ReportActions } from "./catalog-client";

const BASE = "/dashboard/admin/catalog?entity=professors";
const VIEWS: [AdminProfView, string][] = [
  ["all", "All catalog"],
  ["flagged", "Reported"],
  ["review", "Needs review"],
  ["private", "Users' private entries"],
];

export async function ProfQueue({ status }: { status: "open" | "resolved" | "dismissed" }) {
  const reports = await listProfReports(status);
  return (
    <div className="grid gap-3">
      <div className="flex gap-2 text-sm">
        {(["open", "resolved", "dismissed"] as const).map((s) => (
          <Link key={s} href={`${BASE}&tab=queue&status=${s}`} className={cn("rounded-full border px-3 py-1 capitalize", status === s ? "border-primary bg-primary/5" : "text-muted-foreground")}>
            {s}
          </Link>
        ))}
      </div>
      {reports.length === 0 ? (
        <p className="rounded-lg border p-6 text-center text-sm text-muted-foreground">{status === "open" ? "Nothing waiting for review." : `No ${status} reports.`}</p>
      ) : (
        <ul className="grid gap-2">
          {reports.map(({ report: r, name, university, userEmail, visibility }) => (
            <li key={r.id} className="grid gap-2 rounded-lg border p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={r.kind === "problem" ? "destructive" : "secondary"}>{r.kind === "problem" ? "Problem" : r.kind === "edit" ? "Suggested edit" : "Catalog suggestion"}</Badge>
                <Link href={`/dashboard/admin/catalog/professors/${r.professorId}`} className="font-medium underline-offset-4 hover:underline">
                  {name}
                </Link>
                <span className="text-muted-foreground">{university}</span>
                {visibility === "private" ? <Badge variant="outline">private</Badge> : null}
                <span className="text-xs text-muted-foreground">
                  {userEmail ?? "deleted user"} · {formatDateTime(r.createdAt)}
                </span>
              </div>
              {r.kind === "problem" ? (
                <p>
                  {PROF_REPORT_REASON_LABELS[r.reason as ProfReportReason] ?? r.reason}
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
              {status === "open" ? <ReportActions reportId={r.id} kind={r.kind} opportunityId={r.professorId} entity="professors" /> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export async function ProfRecords({ sp }: { sp: Record<string, string | string[] | undefined> }) {
  const view = VIEWS.find(([v]) => v === sp.view)?.[0] ?? "all";
  const q = typeof sp.q === "string" ? sp.q.slice(0, 100) : "";
  const page = Math.max(1, Number.parseInt(typeof sp.page === "string" ? sp.page : "1", 10) || 1);
  const { rows, hasMore } = await adminListProfessors(view, q, { limit: 50, offset: (page - 1) * 50 });
  const link = (extra: Record<string, string>) => `/dashboard/admin/catalog?${new URLSearchParams({ entity: "professors", tab: "records", view, ...(q ? { q } : {}), ...extra })}`;
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {VIEWS.map(([v, label]) => (
          <Link key={v} href={`${BASE}&tab=records&view=${v}`} className={cn("rounded-full border px-3 py-1", view === v ? "border-primary bg-primary/5" : "text-muted-foreground")}>
            {label}
          </Link>
        ))}
        <form className="ml-auto flex gap-2" role="search">
          <input type="hidden" name="entity" value="professors" />
          <input type="hidden" name="tab" value="records" />
          <input type="hidden" name="view" value={view} />
          <label htmlFor="q" className="sr-only">
            Search professors
          </label>
          <Input id="q" name="q" defaultValue={q} placeholder="Name, university or link" className="w-64" />
          <button className={buttonVariants({ variant: "outline", size: "sm" })} type="submit">
            Search
          </button>
        </form>
      </div>
      {rows.length === 0 ? (
        <p className="rounded-lg border p-6 text-center text-sm text-muted-foreground">No professors here. The catalog fills from verified search results and approved suggestions.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Professor</TableHead>
              <TableHead>Verification</TableHead>
              <TableHead>Link</TableHead>
              <TableHead>Saves</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(({ prof, saves, ownerEmail }) => (
              <TableRow key={prof.id} className="align-top">
                <TableCell className="max-w-96">
                  <Link href={`/dashboard/admin/catalog/professors/${prof.id}`} className="font-medium underline-offset-4 hover:underline">
                    {prof.fullName}
                  </Link>
                  <span className="block text-xs text-muted-foreground">
                    {prof.university} · {prof.createdVia}
                    {prof.visibility === "private" ? ` · by ${ownerEmail ?? "deleted user"}` : ""}
                  </span>
                  <code className="block text-[10px] text-muted-foreground">{prof.id}</code>
                </TableCell>
                <TableCell>
                  {prof.verificationStatus.replace("_", " ")}
                  {prof.flagged ? <Badge variant="destructive" className="ml-1">reported</Badge> : null}
                </TableCell>
                <TableCell className="text-xs">{LINK_STATUS_LABELS[prof.linkStatus]}</TableCell>
                <TableCell>{saves}</TableCell>
                <TableCell className="text-right">
                  <RecordActions id={prof.id} title={prof.fullName} saves={saves} isPrivate={prof.visibility === "private"} entity="professors" />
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

export async function ProfMerge() {
  const pairs = await profMergeCandidates();
  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted-foreground">
        Candidates are catalog professors at the same university whose names are at least 60% similar. Merging keeps the first record and moves every user&apos;s list entry, draft,
        email, publication, report and history entry to it; the other record is retired, not deleted.
      </p>
      {pairs.length === 0 ? (
        <p className="rounded-lg border p-6 text-center text-sm text-muted-foreground">No likely duplicates found.</p>
      ) : (
        <ul className="grid gap-2">
          {pairs.map((p) => (
            <li key={`${p.aId}-${p.bId}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
              <span>
                <Link href={`/dashboard/admin/catalog/professors/${p.aId}`} className="font-medium underline-offset-4 hover:underline">
                  {p.aName}
                </Link>{" "}
                ←{" "}
                <Link href={`/dashboard/admin/catalog/professors/${p.bId}`} className="underline-offset-4 hover:underline">
                  {p.bName}
                </Link>
                <span className="block text-xs text-muted-foreground">
                  {p.university} · {Math.round(p.score * 100)}% similar
                </span>
              </span>
              <MergePairButton keep={p.aId} remove={p.bId} entity="professors" />
            </li>
          ))}
        </ul>
      )}
      <section aria-labelledby="manual-merge" className="grid gap-2 rounded-lg border p-4">
        <h2 id="manual-merge" className="text-sm font-medium">
          Merge any two professor records
        </h2>
        <MergeForm entity="professors" />
      </section>
    </div>
  );
}
