import { AddKeyForm } from "@/components/ai/add-key-form";
import { KeyTable } from "@/components/ai/key-table";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { KEY_PROVIDERS } from "@/lib/ai/constants";
import { listKeys } from "@/lib/ai/keys";
import { toKeyRows } from "@/lib/ai/views";
import { requireAdmin } from "@/lib/auth/guards";
import {
  addPlatformKeyAction,
  deletePlatformKeyAction,
  setDefaultPlatformKeyAction,
  testPlatformKeyAction,
  updatePlatformKeyAction,
} from "../actions";

export const metadata = { title: "Platform keys · AI · Admin" };

export default async function PlatformKeysPage() {
  await requireAdmin({ next: "/dashboard/admin/ai/keys" });
  const rows = await toKeyRows(await listKeys({ type: "platform" }));
  return (
    <div className="grid gap-6">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Platform keys</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          Your own provider keys. They are used for users without a key (Hybrid), for everyone (Platform only), and for you. Add at
          least one AI provider and, for discovery features later, one search provider.
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Keys</h2>
          </CardTitle>
          <CardDescription>The default key of each provider is used. Keys rejected by the provider are disabled and you are notified.</CardDescription>
        </CardHeader>
        <CardContent>
          <KeyTable
            rows={rows}
            emptyText="No platform keys yet. AI features stay unavailable to users without their own key until you add one."
            actions={{ test: testPlatformKeyAction, makeDefault: setDefaultPlatformKeyAction, remove: deletePlatformKeyAction, update: updatePlatformKeyAction }}
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Add a platform key</h2>
          </CardTitle>
          <CardDescription>The key is tested with a free request to the provider as soon as you save it.</CardDescription>
        </CardHeader>
        <CardContent>
          <AddKeyForm providers={KEY_PROVIDERS} action={addPlatformKeyAction} />
        </CardContent>
      </Card>
    </div>
  );
}
