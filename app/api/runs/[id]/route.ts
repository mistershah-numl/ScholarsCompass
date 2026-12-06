import { requireUser } from "@/lib/auth/guards";
import { getRun, sweepStaleRuns } from "@/lib/discovery/opportunities";

/** Live progress for the Discover tab (polled while a run is active). Owner-scoped. */
export async function GET(_req: Request, { params }: RouteContext<"/api/runs/[id]">) {
  const ctx = await requireUser({ next: "/dashboard/opportunities" });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ error: "not found" }, { status: 404 });
  await sweepStaleRuns(ctx.user.id);
  const run = await getRun(ctx.user.id, id);
  if (!run) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json(
    { status: run.status, progress: run.progress, error: run.error, results: Array.isArray(run.results) ? run.results.length : 0 },
    { headers: { "cache-control": "no-store" } },
  );
}
