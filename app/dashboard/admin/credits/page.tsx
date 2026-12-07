import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { parseAiSettings } from "@/lib/ai/settings";
import { requireAdmin } from "@/lib/auth/guards";
import { balanceMismatches } from "@/lib/credits";
import { CREDIT_ACTIONS, CREDIT_ACTION_LABELS } from "@/lib/credits/constants";
import { parseCreditSettings } from "@/lib/credits/settings";
import { CostsForm } from "./credits-client";

export const metadata = { title: "Credits · Admin" };

export default async function AdminCreditsPage() {
  const ctx = await requireAdmin({ next: "/dashboard/admin/credits" });
  const credits = parseCreditSettings(ctx.settings.credits);
  const ai = parseAiSettings(ctx.settings.ai);
  const missing = CREDIT_ACTIONS.filter((a) => credits.costs[a] === undefined);
  const mismatches = await balanceMismatches();
  return (
    <div className="grid gap-6">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Credits</h1>
        <p className="text-sm text-muted-foreground">
          What each AI action costs. Only requests made with the platform keys spend credits
          {ai.byokExemptFromCredits ? "; users' own keys don't" : "; the BYOK exemption is off, so users' own keys spend credits too"}
          {ai.elevatedBypassLimits ? ", and administrators never pay" : ""} (
          <Link href="/dashboard/admin/ai/policy" className="underline underline-offset-4">
            AI policy
          </Link>
          ).
        </p>
      </div>
      {missing.length ? (
        <p role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
          No cost is set for {missing.length} action{missing.length === 1 ? "" : "s"}, so {missing.length === 1 ? "it is" : "they are"} free: {missing.map((a) => CREDIT_ACTION_LABELS[a]).join(", ")}.
        </p>
      ) : null}
      {mismatches.length ? (
        <p role="alert" className="text-sm text-destructive">
          {mismatches.length} balance{mismatches.length === 1 ? " does" : "s do"} not match the ledger. Check the audit log.
        </p>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Cost per action</h2>
          </CardTitle>
          <CardDescription>Decimals with up to 2 places. Blank means free.</CardDescription>
        </CardHeader>
        <CardContent>
          <CostsForm defaults={Object.fromEntries(CREDIT_ACTIONS.map((a) => [a, credits.costs[a] === undefined ? "" : String(credits.costs[a])])) as Record<(typeof CREDIT_ACTIONS)[number], string>} />
        </CardContent>
      </Card>
    </div>
  );
}
