import Link from "next/link";
import { notFound } from "next/navigation";
import { CopyValue, ProofForm } from "@/components/plans/plans-client";
import { PROOF_MAX_BYTES } from "@/lib/plans/constants";
import { uploadCapBytes } from "@/lib/uploads/platform";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/guards";
import { parseCreditSettings } from "@/lib/credits/settings";
import { formatDate } from "@/lib/format";
import { getMyPayment, listAccounts } from "@/lib/plans";
import { PAYMENT_STATUS_LABELS, formatMoney } from "@/lib/plans/constants";
import { isStorageConfigured } from "@/lib/storage";

export const metadata = { title: "Payment" };

export default async function PaymentPage({ params }: PageProps<"/dashboard/plans/payments/[id]">) {
  const { id } = await params;
  const ctx = await requireUser({ next: `/dashboard/plans/payments/${id}` });
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const found = await getMyPayment(ctx.user.id, id);
  if (!found) notFound();
  const { payment: p, plan } = found;
  const accounts = await listAccounts({ activeOnly: true });
  const note = parseCreditSettings(ctx.settings.credits).exchangeNote;
  const open = p.status === "draft" || p.status === "needs_info";
  return (
    <div className="grid max-w-3xl gap-6">
      <div>
        <Link href="/dashboard/plans" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
          ← Plans
        </Link>
        <h1 className="mt-1 font-heading text-2xl font-semibold tracking-tight">
          {plan.name} · {p.reference}
        </h1>
        <div className="mt-1 flex items-center gap-2">
          <Badge variant={p.status === "approved" ? "secondary" : p.status === "rejected" || p.status === "reversed" ? "destructive" : "outline"}>{PAYMENT_STATUS_LABELS[p.status]}</Badge>
          {p.status === "approved" ? (
            <Link href={`/dashboard/plans/receipts/${p.id}`} className="text-sm underline underline-offset-4">
              Receipt
            </Link>
          ) : null}
        </div>
      </div>
      {p.adminMessage && (p.status === "needs_info" || p.status === "rejected") ? (
        <p role="alert" className="rounded-lg border p-3 text-sm">
          <span className="font-medium">From the administrator:</span> {p.adminMessage}
        </p>
      ) : null}
      {p.status === "reversed" && p.reversalReason ? (
        <p role="alert" className="text-sm text-destructive">
          Reversed: {p.reversalReason}
        </p>
      ) : null}
      {open ? (
        <>
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>1. Pay</h2>
              </CardTitle>
              <CardDescription>
                Send {formatMoney(p.amountExpected, p.currency)} to one of these accounts, and put <span className="font-mono font-medium">{p.reference}</span> in the transfer description.
                {note ? ` ${note}` : ""}
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4">
              <CopyValue label="Reference" value={p.reference} />
              <CopyValue label="Amount" value={`${p.amountExpected} ${p.currency}`} />
              {accounts.length ? (
                accounts.map((a) => (
                  <div key={a.id} className="grid gap-1 rounded-lg border p-3">
                    <p className="font-medium">{a.label}</p>
                    {a.bankName ? <CopyValue label="Bank" value={a.bankName} /> : null}
                    {a.accountTitle ? <CopyValue label="Account title" value={a.accountTitle} /> : null}
                    {a.accountNumber ? <CopyValue label="Account number" value={a.accountNumber} /> : null}
                    {a.iban ? <CopyValue label="IBAN" value={a.iban} /> : null}
                    {a.wallet ? <CopyValue label="Wallet" value={a.wallet} /> : null}
                    {a.instructions ? <p className="text-sm whitespace-pre-line text-muted-foreground">{a.instructions}</p> : null}
                    {a.qrKey ? (
                      // eslint-disable-next-line @next/next/no-img-element -- signed short-lived link
                      <img src={`/api/payments/accounts/${a.id}/qr`} alt={`QR code for ${a.label}`} className="size-40 rounded-md border" />
                    ) : null}
                  </div>
                ))
              ) : (
                <p className="text-sm text-muted-foreground">No receiving account is set up yet. Contact the site administrator.</p>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>2. Send the proof</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {!isStorageConfigured() ? (
                <p className="text-sm text-muted-foreground">File storage is not set up on this site, so proofs can&apos;t be uploaded yet.</p>
              ) : accounts.length ? (
                <ProofForm paymentId={p.id} accounts={accounts.map((a) => ({ id: a.id, label: a.label }))} expected={{ amount: p.amountExpected, currency: p.currency }} needsInfo={p.status === "needs_info"} maxBytes={uploadCapBytes(PROOF_MAX_BYTES)} />
              ) : null}
            </CardContent>
          </Card>
        </>
      ) : (
        <Card>
          <CardContent className="grid gap-1 pt-6 text-sm">
            <p>
              Paid {p.amountPaid !== null ? `${p.amountPaid} ${p.currencyPaid}` : ""} on {p.paidOn ?? "—"} · transaction {p.transactionId ?? "—"}
            </p>
            {p.submittedAt ? <p className="text-muted-foreground">Submitted {formatDate(p.submittedAt)}</p> : null}
            {p.proofKey ? (
              <a href={`/api/payments/${p.id}/proof`} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
                View your proof
              </a>
            ) : null}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
