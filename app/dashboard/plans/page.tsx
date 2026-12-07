import Link from "next/link";
import { ChoosePlanButton } from "@/components/plans/plans-client";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { featureAllowed, featureOffMessage } from "@/lib/access/features";
import { requireUser } from "@/lib/auth/guards";
import { getBalances, listLedger } from "@/lib/credits";
import { CREDIT_POOL_LABELS, LEDGER_REASON_LABELS, formatCredits } from "@/lib/credits/constants";
import { formatDate, formatDateTime } from "@/lib/format";
import { currentPlan, listMyPayments, listPlans } from "@/lib/plans";
import { PAYMENT_STATUS_LABELS, formatMoney } from "@/lib/plans/constants";

export const metadata = { title: "Plans and credits" };

export default async function PlansPage() {
  const ctx = await requireUser({ next: "/dashboard/plans" });
  const [plans, current, balances, payments, ledger] = await Promise.all([listPlans({ activeOnly: true }), currentPlan(ctx.user.id), getBalances(ctx.user.id), listMyPayments(ctx.user.id), listLedger(ctx.user.id, 100)]);
  const allowed = featureAllowed(ctx.settings.featureFlags, "payments", ctx.isAdmin);
  return (
    <div className="grid gap-6">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Plans and credits</h1>
        <p className="text-sm text-muted-foreground">
          Credits pay for AI work done with this site&apos;s keys. With{" "}
          <Link href="/dashboard/settings/api-keys" className="underline underline-offset-4">
            your own API key
          </Link>
          , requests use your key instead.
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Your plan</h2>
          </CardTitle>
          <CardDescription>
            {current ? `${current.plan.name}${current.assignment.endsAt ? `, until ${formatDate(current.assignment.endsAt)}` : ", no expiry"}` : "No plan."}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-6 text-sm">
          {(["general", "coach"] as const).map((p) => (
            <div key={p}>
              <p className="text-muted-foreground">{CREDIT_POOL_LABELS[p]} credits</p>
              <p className={`text-2xl font-semibold ${balances[p] < 0 ? "text-destructive" : ""}`}>{formatCredits(balances[p])}</p>
            </div>
          ))}
        </CardContent>
      </Card>

      <section className="grid gap-3" aria-labelledby="plans-h">
        <h2 id="plans-h" className="font-medium">
          Plans
        </h2>
        {!allowed ? (
          <p className="text-sm text-muted-foreground">{featureOffMessage(ctx.settings.featureFlags, "payments")}</p>
        ) : plans.length === 0 ? (
          <p className="text-sm text-muted-foreground">No plans are offered on this site yet.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {plans.map((p) => (
              <div key={p.id} className={`grid content-between gap-3 rounded-xl border p-4 ${p.recommended ? "border-primary" : ""}`}>
                <div className="grid gap-1">
                  <div className="flex items-center gap-2">
                    <h3 className="font-medium">{p.name}</h3>
                    {p.recommended ? <Badge>Recommended</Badge> : null}
                    {current?.plan.id === p.id ? <Badge variant="secondary">Current</Badge> : null}
                  </div>
                  <p className="text-2xl font-semibold">{formatMoney(p.priceAmount, p.currency)}</p>
                  <p className="text-sm text-muted-foreground">{p.durationDays ? `for ${p.durationDays} days` : "one-time"}</p>
                  {p.description ? <p className="text-sm">{p.description}</p> : null}
                  <ul className="mt-1 grid gap-0.5 text-sm">
                    <li>{formatCredits(p.creditsGeneral)} general credits</li>
                    <li>{formatCredits(p.creditsCoach)} Coach credits</li>
                    {p.storageQuotaMb !== null ? <li>{p.storageQuotaMb} MB storage</li> : null}
                    <li>{p.deepDiscovery ? "Deep searches" : "Quick searches only"}</li>
                    {p.maxRunsPerDay !== null ? <li>Up to {p.maxRunsPerDay} searches a day</li> : null}
                    {p.autoRecommendations ? <li>Auto-recommendations</li> : null}
                  </ul>
                </div>
                <ChoosePlanButton planId={p.id} />
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="grid gap-2" aria-labelledby="pay-h">
        <h2 id="pay-h" className="font-medium">
          Payments
        </h2>
        {payments.length ? (
          <ul className="grid gap-2">
            {payments.map(({ payment: p, planName }) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm">
                <Link href={`/dashboard/plans/payments/${p.id}`} className="font-medium underline-offset-4 hover:underline">
                  {planName} · {p.reference}
                </Link>
                <span className="text-muted-foreground">
                  {formatMoney(p.amountExpected, p.currency)} · {formatDate(p.createdAt)}
                </span>
                <Badge variant={p.status === "approved" ? "secondary" : p.status === "rejected" || p.status === "reversed" ? "destructive" : "outline"}>{PAYMENT_STATUS_LABELS[p.status]}</Badge>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No payments yet.</p>
        )}
      </section>

      <section className="grid gap-2" aria-labelledby="ledger-h">
        <h2 id="ledger-h" className="font-medium">
          Credit history
        </h2>
        {ledger.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Pool</TableHead>
                <TableHead>Change</TableHead>
                <TableHead>Reason</TableHead>
                <TableHead>Reference</TableHead>
                <TableHead>Balance</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {ledger.map((l) => (
                <TableRow key={l.id}>
                  <TableCell>{formatDateTime(l.createdAt)}</TableCell>
                  <TableCell>{CREDIT_POOL_LABELS[l.pool]}</TableCell>
                  <TableCell className={l.delta < 0 ? "" : "text-emerald-700 dark:text-emerald-400"}>{l.delta > 0 ? `+${formatCredits(l.delta)}` : formatCredits(l.delta)}</TableCell>
                  <TableCell>{LEDGER_REASON_LABELS[l.reason]}{l.note ? ` · ${l.note}` : ""}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{l.ref?.startsWith("payment:") ? "Payment" : (l.ref ?? "")}</TableCell>
                  <TableCell>{formatCredits(l.balanceAfter)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <p className="text-sm text-muted-foreground">No credit activity yet.</p>
        )}
      </section>
    </div>
  );
}
