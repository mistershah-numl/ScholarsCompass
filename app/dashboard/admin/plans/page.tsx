import Link from "next/link";
import { AccountForm, PlanForm, PlanSettingsForm } from "@/components/plans/plans-client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireAdmin } from "@/lib/auth/guards";
import { parseCreditSettings } from "@/lib/credits/settings";
import { listAccounts, listPlans } from "@/lib/plans";
import { formatMoney } from "@/lib/plans/constants";
import { isStorageConfigured } from "@/lib/storage";

export const metadata = { title: "Plans · Admin" };

const EMPTY = { name: "", description: "", active: true, sortOrder: 0, priceAmount: "", currency: "USD", durationDays: "30", creditsGeneral: "0", creditsCoach: "0", storageQuotaMb: "", deepDiscovery: true, autoRecommendations: true, maxRunsPerDay: "", recommended: false } as never;

export default async function AdminPlansPage() {
  const ctx = await requireAdmin({ next: "/dashboard/admin/plans" });
  const [plans, accounts] = await Promise.all([listPlans(), listAccounts()]);
  const settings = parseCreditSettings(ctx.settings.credits);
  return (
    <div className="grid gap-6">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Plans and receiving accounts</h1>
        <p className="text-sm text-muted-foreground">
          Nothing is seeded: define the plans you sell and where users pay. Credit costs per action are under{" "}
          <Link href="/dashboard/admin/credits" className="underline underline-offset-4">
            Credits
          </Link>
          .
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Rules</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <PlanSettingsForm plans={plans.map((p) => ({ id: p.id, name: p.name }))} defaults={{ defaultPlanId: settings.defaultPlanId ?? "", expireUnusedAtPlanEnd: settings.expireUnusedAtPlanEnd, exchangeNote: settings.exchangeNote }} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Plans</h2>
          </CardTitle>
          <CardDescription>{plans.length ? `${plans.length} plan${plans.length === 1 ? "" : "s"}` : "No plans yet."}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          {plans.map((p) => (
            <details key={p.id} className="rounded-lg border p-3">
              <summary className="cursor-pointer text-sm font-medium">
                {p.name} · {formatMoney(p.priceAmount, p.currency)} {p.active ? "" : "(not offered)"}
              </summary>
              <div className="mt-3">
                <PlanForm
                  id={p.id}
                  defaults={{
                    name: p.name,
                    description: p.description ?? "",
                    active: p.active,
                    sortOrder: p.sortOrder,
                    priceAmount: p.priceAmount,
                    currency: p.currency,
                    durationDays: p.durationDays ?? undefined,
                    creditsGeneral: p.creditsGeneral,
                    creditsCoach: p.creditsCoach,
                    storageQuotaMb: p.storageQuotaMb ?? undefined,
                    deepDiscovery: p.deepDiscovery,
                    autoRecommendations: p.autoRecommendations,
                    maxRunsPerDay: p.maxRunsPerDay ?? undefined,
                    recommended: p.recommended,
                  }}
                />
              </div>
            </details>
          ))}
          <div className="rounded-lg border border-dashed p-3">
            <h3 className="mb-2 text-sm font-medium">New plan</h3>
            <PlanForm id={null} defaults={EMPTY} />
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Receiving accounts</h2>
          </CardTitle>
          <CardDescription>{isStorageConfigured() ? "Users see the active ones on the payment page." : "File storage is not configured: QR images and payment proofs can't be stored."}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          {accounts.map((a) => (
            <details key={a.id} className="rounded-lg border p-3">
              <summary className="cursor-pointer text-sm font-medium">
                {a.label} {a.active ? "" : "(inactive)"}
              </summary>
              <div className="mt-3">
                <AccountForm
                  account={{ id: a.id, label: a.label, bankName: a.bankName ?? "", accountTitle: a.accountTitle ?? "", accountNumber: a.accountNumber ?? "", iban: a.iban ?? "", wallet: a.wallet ?? "", instructions: a.instructions ?? "", active: a.active, sortOrder: a.sortOrder }}
                />
              </div>
            </details>
          ))}
          <div className="rounded-lg border border-dashed p-3">
            <h3 className="mb-2 text-sm font-medium">New account</h3>
            <AccountForm account={null} />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
