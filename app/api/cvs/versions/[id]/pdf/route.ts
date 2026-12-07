import { requireUser } from "@/lib/auth/guards";
import { CvError, versionPdfUrl } from "@/lib/cv";

/** A version's PDF through a signed link valid for at most 5 minutes. */
export async function GET(request: Request, ctx: RouteContext<"/api/cvs/versions/[id]/pdf">) {
  const auth = await requireUser();
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  try {
    const url = await versionPdfUrl(auth.user.id, id, new URL(request.url).searchParams.get("download") === "1");
    return new Response(null, { status: 302, headers: { location: url, "cache-control": "no-store", "referrer-policy": "no-referrer" } });
  } catch (error) {
    if (error instanceof CvError) return new Response(error.message, { status: 404 });
    throw error;
  }
}
