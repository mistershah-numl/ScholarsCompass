import { requireUser } from "@/lib/auth/guards";
import { statementPdf } from "@/lib/statements";

/** Export a statement to PDF through a LaTeX template (SPEC §L.6). */
export async function GET(request: Request, ctx: RouteContext<"/api/statements/[id]/pdf">) {
  const auth = await requireUser();
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  const v = Number(new URL(request.url).searchParams.get("v"));
  const r = await statementPdf(auth.user.id, id, Number.isInteger(v) && v > 0 ? v : undefined);
  if (!r.ok) return new Response(r.error, { status: 422 });
  return new Response(new Uint8Array(r.pdf), { headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="${r.name}"`, "cache-control": "no-store" } });
}
