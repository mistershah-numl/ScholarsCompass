import { requireUser } from "@/lib/auth/guards";
import { listApplications } from "@/lib/opportunities";
import { APPLICATION_STATUS_LABELS } from "@/lib/opportunities/constants";
import { LIMITS, rateLimit } from "@/lib/rate-limit";

/** CSV export of selected applications (SPEC §F.8). Only the user's own rows. */
export async function GET(req: Request) {
  const ctx = await requireUser({ next: "/dashboard/applications" });
  const limit = await rateLimit("csv-export", ctx.user.id, LIMITS.csvExport);
  if (!limit.ok) return new Response("Too many exports. Try again later.", { status: 429 });
  const ids = new Set(new URL(req.url).searchParams.getAll("id").slice(0, 500));
  const rows = [...(await listApplications(ctx.user.id)), ...(await listApplications(ctx.user.id, { archived: true }))].filter((r) => ids.size === 0 || ids.has(r.saved.id));
  // Neutralise spreadsheet formulas (CSV injection) and quote every cell.
  const cell = (v: unknown) => {
    let s = v === null || v === undefined ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const header = ["Title", "Institution", "Country", "Status", "Priority", "Next deadline (UTC)", "Submitted", "Decision", "Outcome", "Application ID", "Checklist", "Official link", "Notes"];
  const lines = rows.map((r) =>
    [
      r.title,
      r.institution ?? r.provider,
      r.country,
      APPLICATION_STATUS_LABELS[r.saved.status],
      r.saved.priority,
      r.nextDeadline?.toISOString() ?? "",
      r.saved.submittedAt,
      r.saved.decisionAt,
      r.saved.outcome,
      r.saved.applicationRef,
      `${r.saved.checklist.filter((c) => c.done).length}/${r.saved.checklist.length}`,
      r.officialUrl,
      r.saved.notes,
    ]
      .map(cell)
      .join(","),
  );
  const csv = "﻿" + [header.map(cell).join(","), ...lines].join("\r\n");
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="applications-${new Date().toISOString().slice(0, 10)}.csv"`,
      "cache-control": "no-store",
    },
  });
}
