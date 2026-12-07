import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/guards";
import { formatDate } from "@/lib/format";
import { receiptFor } from "@/lib/plans";
import { formatMoney } from "@/lib/plans/constants";
import { PrintButton } from "@/components/plans/print-button";

export const metadata = { title: "Receipt" };

/** A printable receipt for an approved payment (SPEC §M.3). */
export default async function ReceiptPage({ params }: PageProps<"/dashboard/plans/receipts/[id]">) {
  const { id } = await params;
  const ctx = await requireUser({ next: `/dashboard/plans/receipts/${id}` });
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const r = await receiptFor(ctx.isAdmin ? null : ctx.user.id, id);
  if (!r) notFound();
  return (
    <div className="mx-auto grid max-w-xl gap-4 rounded-xl border p-8 print:border-0">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm text-muted-foreground">{ctx.settings.siteName}</p>
          <h1 className="font-heading text-2xl font-semibold">Receipt</h1>
        </div>
        <PrintButton />
      </div>
      <dl className="grid grid-cols-[10rem_1fr] gap-2 text-sm">
        <dt className="text-muted-foreground">Reference</dt>
        <dd className="font-mono">{r.payment.reference}</dd>
        <dt className="text-muted-foreground">Billed to</dt>
        <dd>
          {r.name} ({r.email})
        </dd>
        <dt className="text-muted-foreground">Plan</dt>
        <dd>
          {r.plan.name}
          {r.plan.durationDays ? `, ${r.plan.durationDays} days` : ""}
        </dd>
        <dt className="text-muted-foreground">Amount</dt>
        <dd>{formatMoney(r.payment.amountPaid ?? r.payment.amountExpected, r.payment.currencyPaid ?? r.payment.currency)}</dd>
        <dt className="text-muted-foreground">Paid on</dt>
        <dd>{r.payment.paidOn ?? "—"}</dd>
        <dt className="text-muted-foreground">Approved</dt>
        <dd>{r.payment.approvedAt ? formatDate(r.payment.approvedAt) : "—"}</dd>
        <dt className="text-muted-foreground">Transaction</dt>
        <dd>{r.payment.transactionId ?? "—"}</dd>
      </dl>
    </div>
  );
}
