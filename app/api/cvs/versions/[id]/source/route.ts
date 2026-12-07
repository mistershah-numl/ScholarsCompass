import { zipSync } from "fflate";
import { requireUser } from "@/lib/auth/guards";
import { getVersion } from "@/lib/cv";
import { getObject } from "@/lib/storage";

/** Download the LaTeX source: the .tex alone, or a .zip with every file (SPEC §L.4). */
export async function GET(_request: Request, ctx: RouteContext<"/api/cvs/versions/[id]/source">) {
  const auth = await requireUser();
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  const v = await getVersion(auth.user.id, id);
  if (!v) return new Response("Not found", { status: 404 });
  const entries = Object.entries(v.source.files);
  const base = `cv-v${v.number}`;
  if (entries.length === 1 && "text" in entries[0][1]) {
    return new Response(entries[0][1].text, { headers: { "content-type": "application/x-tex; charset=utf-8", "content-disposition": `attachment; filename="${base}.tex"`, "cache-control": "no-store" } });
  }
  const files: Record<string, Uint8Array> = {};
  for (const [path, f] of entries) {
    if ("text" in f) files[path] = new TextEncoder().encode(f.text);
    else {
      const obj = await getObject(f.key);
      if (obj) files[path] = obj.body;
    }
  }
  return new Response(new Uint8Array(zipSync(files)), { headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="${base}.zip"`, "cache-control": "no-store" } });
}
