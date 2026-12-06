import { requireUser } from "@/lib/auth/guards";
import { buildIcs } from "@/lib/deadlines/ics";
import { getOpportunity } from "@/lib/opportunities";

/** Single-deadline .ics download (SPEC §F.7 "Add to calendar"). */
export async function GET(req: Request, { params }: RouteContext<"/dashboard/opportunities/[id]/calendar">) {
  const { id } = await params;
  const ctx = await requireUser({ next: `/dashboard/opportunities/${id}` });
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  const found = await getOpportunity(ctx.user.id, id);
  const deadlineId = new URL(req.url).searchParams.get("deadline");
  const d = found?.deadlines.find((x) => x.id === deadlineId);
  if (!found || !d) return new Response("Not found", { status: 404 });
  const ics = buildIcs(found.opp.title, [
    {
      uid: `deadline-${d.id}@scholar-compass`,
      title: `Deadline: ${found.opp.title}${d.label ? ` (${d.label})` : ""}`,
      start: d.dueAt,
      description: d.sourceText ? `"${d.sourceText}"\n${found.opp.officialUrl}` : found.opp.officialUrl,
      url: found.opp.portalUrl ?? found.opp.officialUrl,
    },
  ]);
  return new Response(ics, {
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": `attachment; filename="deadline-${d.id.slice(0, 8)}.ics"`,
      "cache-control": "no-store",
    },
  });
}
