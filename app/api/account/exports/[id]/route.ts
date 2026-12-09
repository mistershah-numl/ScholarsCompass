import { requireUser } from "@/lib/auth/guards";
import { exportDownloadUrl } from "@/lib/account/export-zip";

/** Download a data export while it is within its 24 hours (a fresh 5-minute link each time). */
export async function GET(_request: Request, ctx: RouteContext<"/api/account/exports/[id]">) {
  const auth = await requireUser();
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  const url = await exportDownloadUrl(auth.user.id, id);
  if (!url) return new Response("This export has expired. Build a new one.", { status: 410 });
  return new Response(null, { status: 302, headers: { location: url, "cache-control": "no-store", "referrer-policy": "no-referrer" } });
}
