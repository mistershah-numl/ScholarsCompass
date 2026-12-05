import { requireAdmin } from "@/lib/auth/guards";
import { csvCell, parseAuditFilter } from "@/lib/audit/filters";
import { listAudit } from "@/lib/audit/query";

const MAX_ROWS = 50_000;

/** CSV export of the audit log with the page's filters. Non-admins get a 404. */
export async function GET(request: Request) {
  await requireAdmin({ next: "/dashboard/admin/audit" });
  const params = new URL(request.url).searchParams;
  const { filter } = parseAuditFilter((n) => params.get(n));
  const { rows } = await listAudit(filter, { limit: MAX_ROWS });
  const header = ["time", "actor_email", "actor_role", "action", "target_type", "target_id", "target_email", "details", "ip", "user_agent"];
  const lines = [header.join(",")];
  for (const r of rows) {
    lines.push([r.createdAt, r.actorEmail, r.actorRole, r.action, r.targetType, r.targetId, r.targetEmail, r.diff, r.ip, r.userAgent].map(csvCell).join(","));
  }
  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(lines.join("\r\n") + "\r\n", {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="audit-${stamp}.csv"`,
      "cache-control": "no-store",
    },
  });
}
