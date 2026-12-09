import { recordAudit } from "@/lib/audit";
import { stopImpersonation } from "@/lib/admin/impersonation";
import { getCurrentSession } from "@/lib/auth/current";
import { getPublicOrigin, getRequestMeta } from "@/lib/request";

/** Stop viewing as a user. Always allowed, even in read-only mode. */
export async function POST() {
  const origin = await getPublicOrigin();
  const current = await getCurrentSession();
  if (!current || current.user.role === null) return Response.redirect(`${origin}/dashboard`, 303);
  const ended = await stopImpersonation(current.user.id);
  if (ended) {
    await recordAudit({ actor: { id: current.user.id, email: current.user.email, role: current.user.role }, action: "admin.impersonate_stop", targetType: "user", targetId: ended.targetId, ...(await getRequestMeta()) });
    return Response.redirect(`${origin}/dashboard/admin/users/${ended.targetId}`, 303);
  }
  return Response.redirect(`${origin}/dashboard/admin/users`, 303);
}
