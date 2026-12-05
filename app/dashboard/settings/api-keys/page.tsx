import { and, desc, eq } from "drizzle-orm";
import { AddKeyForm } from "@/components/ai/add-key-form";
import { KeyTable } from "@/components/ai/key-table";
import { UsageTable } from "@/components/ai/usage-table";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { KEY_POLICY_LABELS, KEY_PROVIDERS } from "@/lib/ai/constants";
import { listKeys } from "@/lib/ai/keys";
import { parseAiSettings } from "@/lib/ai/settings";
import { listUsage } from "@/lib/ai/usage";
import { toKeyRows } from "@/lib/ai/views";
import { requireUser } from "@/lib/auth/guards";
import { db } from "@/lib/db";
import { auditEvents } from "@/lib/db/schema";
import { formatDateTime } from "@/lib/format";
import {
  acknowledgeUserKeyAction,
  addUserKeyAction,
  deleteUserKeyAction,
  setDefaultUserKeyAction,
  testUserKeyAction,
  updateUserKeyAction,
} from "./actions";

export const metadata = { title: "API keys" };

export default async function ApiKeysPage() {
  const ctx = await requireUser({ next: "/dashboard/settings/api-keys" });
  const ai = parseAiSettings(ctx.settings.ai);
  const keys = await listKeys({ type: "user", userId: ctx.user.id });
  const [rows, usage, reveals] = await Promise.all([
    toKeyRows(keys, { flagUnacknowledged: ai.allowAdminKeyReveal }),
    listUsage({ userId: ctx.user.id }, { limit: 50 }),
    db
      .select({ createdAt: auditEvents.createdAt, diff: auditEvents.diff })
      .from(auditEvents)
      .where(and(eq(auditEvents.action, "key.reveal"), eq(auditEvents.targetType, "user"), eq(auditEvents.targetId, ctx.user.id)))
      .orderBy(desc(auditEvents.createdAt))
      .limit(50),
  ]);
  const policy = KEY_POLICY_LABELS[ai.defaultPolicy];

  return (
    <div className="grid gap-6">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">API keys</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          Use your own AI and search provider keys. This platform&apos;s policy: <strong>{policy.title}</strong>. {policy.description}
        </p>
      </div>

      {ai.allowAdminKeyReveal ? (
        <p
          role="note"
          className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100"
        >
          The administrator of this platform can view keys stored here. Every view is recorded and listed under “Key access history”
          below. Only add a key you&apos;re comfortable sharing, and set a spend cap.
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Your keys</h2>
          </CardTitle>
          <CardDescription>Only the last 4 characters are shown. Deleting a key erases it permanently.</CardDescription>
        </CardHeader>
        <CardContent>
          <KeyTable
            rows={rows}
            showCap
            approvedModels={ai.byokModels}
            emptyText="You have not added any keys. Add one below to use your own provider account."
            actions={{
              test: testUserKeyAction,
              makeDefault: setDefaultUserKeyAction,
              remove: deleteUserKeyAction,
              update: updateUserKeyAction,
              acknowledge: acknowledgeUserKeyAction,
            }}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Add a key</h2>
          </CardTitle>
          <CardDescription>The key is tested with a free request to the provider as soon as you save it.</CardDescription>
        </CardHeader>
        <CardContent>
          <AddKeyForm providers={KEY_PROVIDERS} action={addUserKeyAction} requireDisclosure={ai.allowAdminKeyReveal} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Usage</h2>
          </CardTitle>
          <CardDescription>Your 50 most recent AI and search requests. Costs are estimates from token counts.</CardDescription>
        </CardHeader>
        <CardContent>
          <UsageTable rows={usage.rows} emptyText="No AI requests yet. Usage appears here once you use an AI feature." />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Key access history</h2>
          </CardTitle>
          <CardDescription>Every time an administrator viewed one of your keys.</CardDescription>
        </CardHeader>
        <CardContent>
          {reveals.length ? (
            <ul className="grid gap-2 text-sm" data-testid="key-access-history">
              {reveals.map((r) => {
                const d = (r.diff ?? {}) as { provider?: string; last4?: string };
                return (
                  <li key={r.createdAt.toISOString()}>
                    {formatDateTime(r.createdAt)}: an administrator viewed your {d.provider ?? "API"} key ending in {d.last4 ?? "····"}.
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No administrator has viewed your keys.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
