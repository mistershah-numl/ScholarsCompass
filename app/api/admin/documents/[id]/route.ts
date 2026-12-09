import { eq } from "drizzle-orm";
import { recordAudit } from "@/lib/audit";
import { auditActor, requireAdmin } from "@/lib/auth/guards";
import { db } from "@/lib/db";
import { documents } from "@/lib/db/schema";
import { getRequestMeta } from "@/lib/request";
import { signedGetUrl } from "@/lib/storage";

/** An administrator opens a user's document (BP §5.2). Every view is audited. */
export async function GET(_request: Request, ctx: RouteContext<"/api/admin/documents/[id]">) {
  const auth = await requireAdmin();
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  const [doc] = await db.select({ key: documents.storageKey, userId: documents.userId }).from(documents).where(eq(documents.id, id)).limit(1);
  if (!doc) return new Response("Not found", { status: 404 });
  await recordAudit({ actor: auditActor(auth), action: "admin.document_view", targetType: "user", targetId: doc.userId, diff: { documentId: id }, ...(await getRequestMeta()) });
  return new Response(null, { status: 302, headers: { location: await signedGetUrl(doc.key, 300), "cache-control": "no-store", "referrer-policy": "no-referrer" } });
}
