import { requireUser } from "@/lib/auth/guards";
import { accountQrUrl } from "@/lib/plans";

/** The QR image of a receiving account, through a short-lived signed link. */
export async function GET(_request: Request, ctx: RouteContext<"/api/payments/accounts/[id]/qr">) {
  await requireUser();
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  const url = await accountQrUrl(id);
  if (!url) return new Response("Not found", { status: 404 });
  return new Response(null, { status: 302, headers: { location: url, "cache-control": "no-store" } });
}
