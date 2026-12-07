import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireAdmin } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/format";
import { adminPaymentQueue } from "@/lib/plans";
import { PAYMENT_STATUSES, PAYMENT_STATUS_LABELS, amountMismatch, formatMoney, type PaymentStatus } from "@/lib/plans/constants";

export const metadata = { title: "Payments · Admin" };

export default async function AdminPaymentsPage({ searchParams }: PageProps<"/dashboard/admin/payments">) {
  await requireAdmin({ next: "/dashboard/admin/payments" });
  const sp = await searchParams;
  const status = (["open", "all", ...PAYMENT_STATUSES.filter((s) => s !== "draft")] as string[]).includes(String(sp.status)) ? (String(sp.status) as PaymentStatus | "open" | "all") : "open";
  const sort = sp.sort === "newest" ? "newest" : "oldest";
  const rows = await adminPaymentQueue(status, sort);
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-semibold tracking-tight">Payments</h1>
          <p className="text-sm text-muted-foreground">Review proofs of payment. Approving assigns the plan and credits once, even if clicked twice.</p>
        </div>
        <Link href="/dashboard/admin/plans" className={buttonVariants({ variant: "outline" })}>
          Plans and accounts
        </Link>
      </div>
      <form className="flex flex-wrap items-end gap-2 text-sm">
        <label className="grid gap-1">
          Status
          <NativeSelect name="status" defaultValue={status}>
            <option value="open">Waiting (pending or needs info)</option>
            <option value="all">All submitted</option>
            {PAYMENT_STATUSES.filter((s) => s !== "draft").map((s) => (
              <option key={s} value={s}>
                {PAYMENT_STATUS_LABELS[s]}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="grid gap-1">
          Sort
          <NativeSelect name="sort" defaultValue={sort}>
            <option value="oldest">Oldest first</option>
            <option value="newest">Newest first</option>
          </NativeSelect>
        </label>
        <button type="submit" className={buttonVariants({ variant: "outline" })}>
          Apply
        </button>
      </form>
      {rows.length ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Reference</TableHead>
              <TableHead>User</TableHead>
              <TableHead>Plan</TableHead>
              <TableHead>Paid</TableHead>
              <TableHead>Submitted</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(({ payment: p, planName, email }) => (
              <TableRow key={p.id}>
                <TableCell>
                  <Link href={`/dashboard/admin/payments/${p.id}`} className="font-mono underline underline-offset-4">
                    {p.reference}
                  </Link>
                </TableCell>
                <TableCell>{email}</TableCell>
                <TableCell>{planName}</TableCell>
                <TableCell className={amountMismatch(p.amountExpected, p.currency, p.amountPaid, p.currencyPaid) ? "font-medium text-destructive" : ""}>
                  {p.amountPaid !== null ? `${p.amountPaid} ${p.currencyPaid}` : "—"} <span className="text-xs text-muted-foreground">of {formatMoney(p.amountExpected, p.currency)}</span>
                </TableCell>
                <TableCell>{p.submittedAt ? formatDateTime(p.submittedAt) : "—"}</TableCell>
                <TableCell>
                  <Badge variant={p.status === "approved" ? "secondary" : p.status === "pending" ? "default" : "outline"}>{PAYMENT_STATUS_LABELS[p.status]}</Badge>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <p className="text-sm text-muted-foreground">Nothing here. Payments appear once users submit a proof.</p>
      )}
    </div>
  );
}
