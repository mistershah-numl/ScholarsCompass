import { refreshImpersonationCookie } from "@/lib/admin/impersonation";
import { getCurrentSession } from "@/lib/auth/current";
import { getPublicOrigin } from "@/lib/request";

/** Apply write mode after the owner approved it (the cookie can only follow the database). */
export async function POST() {
  const origin = await getPublicOrigin();
  const current = await getCurrentSession();
  if (current && current.user.role !== null) await refreshImpersonationCookie(current.user.id);
  return Response.redirect(`${origin}/dashboard`, 303);
}
