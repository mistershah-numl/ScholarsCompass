import Link from "next/link";
import { notFound } from "next/navigation";
import { ReviewActions } from "@/components/plans/plans-client";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireAdmin } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/format";
import { adminGetPayment } from "@/lib/plans";
import { PAYMENT_STATUS_LABELS, amountMismatch, formatMoney } from "@/lib/plans/constants";

export const metadata = { title: "Payment review · Admin" };

export default async function AdminPaymentPage({ params }: PageProps<"/dashboard/admin/payments/[id]">) {
  const { id } = await params;
  await requireAdmin({ next: `/dashboard/admin/payments/${id}` });
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const r = await adminGetPayment(id);
  if (!r || r.payment.status === "draft") notFound();
  const p = r.payment;
  const mismatch = amountMismatch(p.amountExpected, p.currency, p.amountPaid, p.currencyPaid);
  return (
    <div className="grid gap-6">
      <div>
        <Link href="/dashboard/admin/payments" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
          ← Payments
        </Link>
        <h1 className="mt-1 font-heading text-2xl font-semibold tracking-tight">
          <span className="font-mono">{p.reference}</span> · {r.plan.name}
        </h1>
        <Badge className="mt-1">{PAYMENT_STATUS_LABELS[p.status]}</Badge>
      </div>
      <div className="grid gap-6 lg:grid-cols-[1fr_24rem]">
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Proof</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {p.proofKey ? (
              p.proofMime === "application/pdf" ? (
                <iframe src={`/api/payments/${p.id}/proof`} title="Proof of payment" className="h-[70svh] w-full rounded-md border" />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element -- signed short-lived link
                <img src={`/api/payments/${p.id}/proof`} alt="Proof of payment" className="max-h-[70svh] rounded-md border object-contain" />
              )
            ) : (
              <p className="text-sm text-muted-foreground">No proof attached.</p>
            )}
          </CardContent>
        </Card>
        <div className="grid content-start gap-6">
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Details</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-[8rem_1fr] gap-1.5 text-sm">
                <dt className="text-muted-foreground">User</dt>
                <dd>
                  <Link href={`/dashboard/admin/users/${p.userId}`} className="underline underline-offset-4">
                    {r.name}
                  </Link>{" "}
                  <span className="text-muted-foreground">{r.email}</span>
                </dd>
                <dt className="text-muted-foreground">Expected</dt>
                <dd>{formatMoney(p.amountExpected, p.currency)}</dd>
                <dt className="text-muted-foreground">Paid</dt>
                <dd className={mismatch ? "font-medium text-destructive" : ""}>
                  {p.amountPaid !== null ? `${p.amountPaid} ${p.currencyPaid}` : "—"}
                  {mismatch ? " (does not match)" : ""}
                </dd>
                <dt className="text-muted-foreground">Account</dt>
                <dd>{r.account?.label ?? "—"}</dd>
                <dt className="text-muted-foreground">Transaction</dt>
                <dd className="break-all">{p.transactionId ?? "—"}</dd>
                <dt className="text-muted-foreground">Paid on</dt>
                <dd>{p.paidOn ?? "—"}</dd>
                <dt className="text-muted-foreground">Submitted</dt>
                <dd>{p.submittedAt ? formatDateTime(p.submittedAt) : "—"}</dd>
                {p.note ? (
                  <>
                    <dt className="text-muted-foreground">Note</dt>
                    <dd className="whitespace-pre-line">{p.note}</dd>
                  </>
                ) : null}
                {p.userReply ? (
                  <>
                    <dt className="text-muted-foreground">User reply</dt>
                    <dd className="whitespace-pre-line">{p.userReply}</dd>
                  </>
                ) : null}
                {p.adminMessage ? (
                  <>
                    <dt className="text-muted-foreground">Admin message</dt>
                    <dd className="whitespace-pre-line">{p.adminMessage}</dd>
                  </>
                ) : null}
              </dl>
              {r.duplicates.length ? (
                <p role="alert" className="mt-3 text-sm text-destructive">
                  This transaction ID was also used on:{" "}
                  {r.duplicates.map((d, i) => (
                    <span key={d.id}>
                      {i ? ", " : ""}
                      <Link href={`/dashboard/admin/payments/${d.id}`} className="font-mono underline underline-offset-4">
                        {d.reference}
                      </Link>{" "}
                      ({PAYMENT_STATUS_LABELS[d.status]})
                    </span>
                  ))}
                </p>
              ) : null}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Decision</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ReviewActions id={p.id} status={p.status} />
              {p.status === "approved" ? (
                <Link href={`/dashboard/plans/receipts/${p.id}`} className="mt-3 inline-block text-sm underline underline-offset-4">
                  Receipt
                </Link>
              ) : null}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
