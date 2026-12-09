import Link from "next/link";
import { AuditTable } from "@/components/admin/audit-table";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requireAdmin } from "@/lib/auth/guards";
import { AuditRetentionForm } from "./retention-form";
import { parseAuditFilter } from "@/lib/audit/filters";
import { listAudit } from "@/lib/audit/query";

export const metadata = { title: "Audit log · Admin" };
const PAGE = 50;

export default async function AuditPage({ searchParams }: PageProps<"/dashboard/admin/audit">) {
  const ctx = await requireAdmin({ next: "/dashboard/admin/audit" });
  const sp = await searchParams;
  const { filter, raw } = parseAuditFilter((n) => sp[n]);
  const pageParam = Array.isArray(sp.page) ? sp.page[0] : sp.page;
  const page = Math.max(1, Number.parseInt(pageParam ?? "1", 10) || 1);
  const { rows, total } = await listAudit(filter, { limit: PAGE, offset: (page - 1) * PAGE });
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const query = (extra: Record<string, string>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...raw, ...extra })) if (v) q.set(k, v);
    return q.toString();
  };

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-semibold tracking-tight">Audit log</h1>
          <p className="text-sm text-muted-foreground">
            Every administrative and security event. Entries cannot be edited or deleted. {total} matching.
            {ctx.settings.auditRetentionDays ? ` Kept for ${ctx.settings.auditRetentionDays} days.` : " Kept forever."}
          </p>
          {ctx.isOwner ? <AuditRetentionForm days={ctx.settings.auditRetentionDays} /> : null}
        </div>
        <a href={`/dashboard/admin/audit/export?${query({})}`} className={buttonVariants({ variant: "outline" })}>
          Export CSV
        </a>
      </div>
      <form method="get" className="flex flex-wrap items-end gap-3" role="search">
        {raw.user ? <input type="hidden" name="user" value={raw.user} /> : null}
        <label className="grid gap-1 text-sm">
          Search
          <Input name="q" defaultValue={raw.q} placeholder="Email, action or target" className="w-60" />
        </label>
        <label className="grid gap-1 text-sm">
          Action starts with
          <Input name="action" defaultValue={raw.action} placeholder="e.g. key. or user." className="w-44" />
        </label>
        <label className="grid gap-1 text-sm">
          From
          <Input type="date" name="from" defaultValue={raw.from} />
        </label>
        <label className="grid gap-1 text-sm">
          To
          <Input type="date" name="to" defaultValue={raw.to} />
        </label>
        <button type="submit" className={buttonVariants({ variant: "outline" })}>
          Filter
        </button>
        {raw.user || raw.q || raw.action || raw.from || raw.to ? (
          <Link href="/dashboard/admin/audit" className={buttonVariants({ variant: "ghost" })}>
            Clear
          </Link>
        ) : null}
      </form>
      {raw.user ? (
        <p className="text-sm text-muted-foreground">
          Showing events by or about <Link className="underline underline-offset-4" href={`/dashboard/admin/users/${raw.user}`}>this user</Link>.
        </p>
      ) : null}
      <AuditTable rows={rows} emptyText="No events match these filters." />
      {pages > 1 ? (
        <nav aria-label="Pagination" className="flex items-center gap-3 text-sm">
          {page > 1 ? (
            <Link className={buttonVariants({ variant: "outline", size: "sm" })} href={`/dashboard/admin/audit?${query({ page: String(page - 1) })}`}>
              Previous
            </Link>
          ) : null}
          <span>
            Page {page} of {pages}
          </span>
          {page < pages ? (
            <Link className={buttonVariants({ variant: "outline", size: "sm" })} href={`/dashboard/admin/audit?${query({ page: String(page + 1) })}`}>
              Next
            </Link>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}
