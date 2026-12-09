import { recordAudit } from "@/lib/audit";
import { activeImpersonation, refreshImpersonationCookie, requestWriteMode } from "@/lib/admin/impersonation";
import { getCurrentSession } from "@/lib/auth/current";
import { getPublicOrigin, getRequestMeta } from "@/lib/request";

/** Ask for write mode while viewing as a user. The owner's own request is approved at once. */
export async function POST() {
  const origin = await getPublicOrigin();
  const current = await getCurrentSession();
  if (!current || current.user.role === null) return Response.redirect(`${origin}/dashboard`, 303);
  const active = await activeImpersonation(current.user.id);
  if (!active) return Response.redirect(`${origin}/dashboard`, 303);
  const r = await requestWriteMode(current.user.id, active.id, current.user.role === "owner");
  await recordAudit({ actor: { id: current.user.id, email: current.user.email, role: current.user.role }, action: r === "approved" ? "admin.impersonate_write_on" : "admin.impersonate_write_requested", targetType: "user", targetId: active.targetId, ...(await getRequestMeta()) });
  if (r === "approved") await refreshImpersonationCookie(current.user.id);
  return Response.redirect(`${origin}/dashboard?write=${r ?? "none"}`, 303);
}
