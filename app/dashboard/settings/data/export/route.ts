import { exportUserData } from "@/lib/account";
import { recordAudit } from "@/lib/audit";
import { auditActor, requireUser } from "@/lib/auth/guards";
import { LIMITS, rateLimit } from "@/lib/rate-limit";
import { getRequestMeta } from "@/lib/request";

/** Export my data (SPEC §O.3): only the signed-in user's own records. */
export async function GET() {
  const ctx = await requireUser({ next: "/dashboard/settings/data" });
  const limit = await rateLimit("data-export", ctx.user.id, LIMITS.passwordReset);
  if (!limit.ok) return new Response("Too many exports. Try again later.", { status: 429 });
  const data = await exportUserData(ctx.user.id);
  await recordAudit({ actor: auditActor(ctx), action: "account.data_exported", targetType: "user", targetId: ctx.user.id, ...(await getRequestMeta()) });
  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="scholar-compass-data-${stamp}.json"`,
      "cache-control": "no-store",
    },
  });
}
