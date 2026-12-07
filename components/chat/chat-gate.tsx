import "server-only";
import Link from "next/link";
import { featureAllowed, featureOffMessage } from "@/lib/access/features";
import type { AuthContext } from "@/lib/auth/guards";
import { creditCost } from "@/lib/credits";
import { EntityChat } from "./entity-chat";

/** Entity chat if the site allows it, with the web-lookup option when that is allowed too. */
export async function GatedEntityChat({ ctx, scope, entityId }: { ctx: AuthContext; scope: "opportunity" | "professor"; entityId: string }) {
  if (!featureAllowed(ctx.settings.featureFlags, "contextual_chat", ctx.isAdmin)) {
    return <p className="text-sm text-muted-foreground">{featureOffMessage(ctx.settings.featureFlags, "contextual_chat")}</p>;
  }
  const lookup = featureAllowed(ctx.settings.featureFlags, "chat_web_lookup", ctx.isAdmin) ? { cost: await creditCost("web_lookup") } : undefined;
  return (
    <div className="grid gap-2">
      <EntityChat userId={ctx.user.id} scope={scope} entityId={entityId} webLookup={lookup} />
      <p className="text-xs text-muted-foreground">
        Answers can be wrong. Check facts on the official page. Your own key is used if you added one in{" "}
        <Link href="/dashboard/settings/api-keys" className="underline underline-offset-4">
          API keys
        </Link>
        .
      </p>
    </div>
  );
}
