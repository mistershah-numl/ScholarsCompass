import { and, desc, eq, ilike, isNotNull, or, sql, type SQL } from "drizzle-orm";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireAdmin } from "@/lib/auth/guards";
import { db } from "@/lib/db";
import { userRoles, users, userTotp } from "@/lib/db/schema";
import { formatDate, formatDateTime } from "@/lib/format";
import { UserRowActions } from "./users-client";
import { ApproveWriteButton } from "./[id]/user-detail-client";
import { pendingWriteRequests } from "@/lib/admin/impersonation";

export const metadata = { title: "Users · Admin" };
const PAGE_SIZE = 25;

export default async function UsersAdminPage({ searchParams }: PageProps<"/dashboard/admin/users">) {
  const ctx = await requireAdmin({ next: "/dashboard/admin/users" });
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const page = Math.max(1, Number.parseInt(typeof params.page === "string" ? params.page : "1", 10) || 1);

  const status = ["active", "suspended", "banned"].includes(String(params.status)) ? (String(params.status) as "active" | "suspended" | "banned") : null;
  const sort = params.sort === "active" ? "active" : params.sort === "name" ? "name" : "created";
  const parts: SQL[] = [];
  if (q) parts.push(or(ilike(users.email, `%${q.replace(/[%_\\]/g, "\\$&")}%`), ilike(users.name, `%${q.replace(/[%_\\]/g, "\\$&")}%`))!);
  if (status) parts.push(eq(users.status, status));
  const where: SQL | undefined = parts.length ? and(...parts) : undefined;
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        status: users.status,
        role: userRoles.role,
        totp: userTotp.enabledAt,
        lastActiveAt: users.lastActiveAt,
        createdAt: users.createdAt,
        credits: sql<string>`(select coalesce(string_agg(pool || ' ' || balance::text, ' · ' order by pool desc), '') from credit_balances cb where cb.user_id = ${users.id})`,
        plan: sql<string | null>`(select p.name from user_plans up join plans p on p.id = up.plan_id where up.user_id = ${users.id} and up.ended_at is null and up.starts_at <= now() and (up.ends_at is null or up.ends_at > now()) order by up.starts_at desc limit 1)`,
        keySource: sql<string>`(select case when bool_or(au.key_source = 'user') and bool_or(au.key_source = 'platform') then 'both' when bool_or(au.key_source = 'user') then 'own key' when bool_or(au.key_source = 'platform') then 'platform' else '—' end from ai_usage au where au.user_id = ${users.id} and au.created_at > now() - interval '30 days')`,
      })
      .from(users)
      .leftJoin(userRoles, eq(userRoles.userId, users.id))
      .leftJoin(userTotp, and(eq(userTotp.userId, users.id), isNotNull(userTotp.enabledAt)))
      .where(where)
      .orderBy(sort === "active" ? sql`${users.lastActiveAt} desc nulls last` : sort === "name" ? sql`lower(${users.name})` : desc(users.createdAt))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
    db.select({ total: sql<number>`count(*)::int` }).from(users).where(where),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const link = (p: number) => `/dashboard/admin/users?${new URLSearchParams({ ...(q ? { q } : {}), ...(status ? { status } : {}), sort, page: String(p) })}`;
  const approvals = ctx.isOwner ? await pendingWriteRequests() : [];

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-semibold tracking-tight">Users</h1>
          <p className="text-sm text-muted-foreground">
            {total} account{total === 1 ? "" : "s"}
            {q ? ` matching "${q}"` : ""}
          </p>
        </div>
        <form className="flex gap-2" role="search">
          <label htmlFor="q" className="sr-only">
            Search users
          </label>
          <Input id="q" name="q" defaultValue={q} placeholder="Search name or email" className="w-56" />
          <select name="status" defaultValue={status ?? ""} aria-label="Status" className="h-9 rounded-md border bg-background px-2 text-sm">
            <option value="">Any status</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
            <option value="banned">Banned</option>
          </select>
          <select name="sort" defaultValue={sort} aria-label="Sort" className="h-9 rounded-md border bg-background px-2 text-sm">
            <option value="created">Newest</option>
            <option value="active">Last active</option>
            <option value="name">Name</option>
          </select>
          <button type="submit" className={buttonVariants({ variant: "outline" })}>
            Search
          </button>
          <a href={`/dashboard/admin/users/export?${new URLSearchParams({ ...(q ? { q } : {}), ...(status ? { status } : {}) })}`} className={buttonVariants({ variant: "outline" })} download>
            CSV
          </a>
        </form>
      </div>
      {approvals.length ? (
        <div role="status" className="grid gap-2 rounded-lg border border-red-500/40 bg-red-500/5 p-3 text-sm">
          <p className="font-medium">Write-mode requests</p>
          {approvals.map((a) => (
            <div key={a.id} className="flex flex-wrap items-center gap-2">
              <span>
                <Link href={`/dashboard/admin/users/${a.adminId}`} className="underline underline-offset-4">
                  An administrator
                </Link>{" "}
                viewing as{" "}
                <Link href={`/dashboard/admin/users/${a.targetId}`} className="underline underline-offset-4">
                  this user
                </Link>
                : “{a.reason}”
              </span>
              <ApproveWriteButton id={a.id} />
            </div>
          ))}
        </div>
      ) : null}
      {rows.length === 0 ? (
        <p className="rounded-lg border p-6 text-center text-sm text-muted-foreground">{q ? "No users match this search." : "No users yet."}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>User</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Plan and credits</TableHead>
              <TableHead>Keys used</TableHead>
              <TableHead>2FA</TableHead>
              <TableHead>Last active</TableHead>
              <TableHead>Joined</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((u) => (
              <TableRow key={u.id} className="align-top">
                <TableCell>
                  <Link href={`/dashboard/admin/users/${u.id}`} className="block font-medium underline-offset-4 hover:underline">
                    {u.name}
                  </Link>
                  <span className="block text-xs text-muted-foreground">{u.email}</span>
                </TableCell>
                <TableCell className="capitalize">{u.role ?? "user"}</TableCell>
                <TableCell>
                  <Badge variant={u.status === "active" ? "secondary" : "destructive"} className="capitalize">
                    {u.status}
                  </Badge>
                </TableCell>
                <TableCell className="text-xs">
                  {u.plan ?? "No plan"}
                  <span className="block text-muted-foreground">{u.credits || "no credits"}</span>
                </TableCell>
                <TableCell className="text-xs">{u.keySource}</TableCell>
                <TableCell>{u.totp ? "On" : "Off"}</TableCell>
                <TableCell>{formatDateTime(u.lastActiveAt)}</TableCell>
                <TableCell>{formatDate(u.createdAt)}</TableCell>
                <TableCell className="text-right">
                  <UserRowActions user={{ id: u.id, email: u.email, status: u.status, role: u.role }} actorIsOwner={ctx.isOwner} actorId={ctx.user.id} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {pages > 1 ? (
        <nav aria-label="Pagination" className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">
            Page {page} of {pages}
          </span>
          <div className="flex gap-2">
            {page > 1 ? (
              <Link className={buttonVariants({ variant: "outline", size: "sm" })} href={link(page - 1)}>
                Previous
              </Link>
            ) : null}
            {page < pages ? (
              <Link className={buttonVariants({ variant: "outline", size: "sm" })} href={link(page + 1)}>
                Next
              </Link>
            ) : null}
          </div>
        </nav>
      ) : null}
    </div>
  );
}
