import { eq } from "drizzle-orm";
import { recordAudit } from "@/lib/audit";
import { auditActor, requireAdmin } from "@/lib/auth/guards";
import { db } from "@/lib/db";
import { cvVersions } from "@/lib/db/schema";
import { getRequestMeta } from "@/lib/request";
import { signedGetUrl } from "@/lib/storage";

/** An administrator opens a user's compiled CV (BP §5.2), or its source with ?source=1. Audited. */
export async function GET(request: Request, ctx: RouteContext<"/api/admin/cv-versions/[id]">) {
  const auth = await requireAdmin();
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  const [v] = await db.select().from(cvVersions).where(eq(cvVersions.id, id)).limit(1);
  if (!v) return new Response("Not found", { status: 404 });
  const source = new URL(request.url).searchParams.get("source") === "1";
  await recordAudit({ actor: auditActor(auth), action: source ? "admin.cv_source_view" : "admin.cv_view", targetType: "user", targetId: v.userId, diff: { versionId: id }, ...(await getRequestMeta()) });
  if (source) {
    const main = v.source.files[v.source.main];
    return new Response(main && "text" in main ? main.text : "", { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  }
  if (!v.pdfKey) return new Response("Not compiled", { status: 404 });
  return new Response(null, { status: 302, headers: { location: await signedGetUrl(v.pdfKey, 300), "cache-control": "no-store" } });
}
