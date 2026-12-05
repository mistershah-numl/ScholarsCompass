import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { parseAiSettings } from "@/lib/ai/settings";
import { platformMonthSpend } from "@/lib/ai/usage";
import { requireAdmin } from "@/lib/auth/guards";
import { KeyRevealToggle, PolicyForm } from "./policy-form";

export const metadata = { title: "AI policy · Admin" };

const usd = (n: number) => `$${n.toFixed(2)}`;

export default async function AiPolicyPage() {
  const ctx = await requireAdmin({ next: "/dashboard/admin/ai/policy" });
  const ai = parseAiSettings(ctx.settings.ai);
  const spend = await platformMonthSpend();
  const { allowAdminKeyReveal } = ai;
  const form = {
    defaultPolicy: ai.defaultPolicy,
    featurePolicies: ai.featurePolicies,
    byokExemptFromCredits: ai.byokExemptFromCredits,
    fallbackToPlatformOnUserKeyFailure: ai.fallbackToPlatformOnUserKeyFailure,
    elevatedBypassLimits: ai.elevatedBypassLimits,
    platformMonthlyBudgetUsd: ai.platformMonthlyBudgetUsd ?? "",
    perUserDailyBudgetUsd: ai.perUserDailyBudgetUsd ?? "",
    perUserDailyRequests: ai.perUserDailyRequests ?? "",
    storePromptBodies: ai.storePromptBodies,
    logRetentionDays: ai.logRetentionDays,
  };
  return (
    <div className="grid gap-6">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Policy &amp; limits</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Platform spend this month: <strong>{usd(spend)}</strong>
          {ai.platformMonthlyBudgetUsd !== null ? <> of {usd(ai.platformMonthlyBudgetUsd)} budget</> : " (no budget set)"}.
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Who pays for AI</h2>
          </CardTitle>
          <CardDescription>Changes apply to the next request.</CardDescription>
        </CardHeader>
        <CardContent>
          <PolicyForm defaults={form} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Viewing user keys</h2>
          </CardTitle>
          <CardDescription>
            {allowAdminKeyReveal
              ? "On. Administrators can reveal a user's key after entering their password, a two-factor code and a reason. Each view is recorded and shown to the user."
              : "Off. Nobody can view the keys users store, only the last 4 characters."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {ctx.isOwner ? (
            <KeyRevealToggle enabled={allowAdminKeyReveal} />
          ) : (
            <p className="text-sm text-muted-foreground">Only the owner can change this.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
