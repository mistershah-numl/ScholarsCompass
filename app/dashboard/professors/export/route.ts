import { requireUser } from "@/lib/auth/guards";
import { outreachForExport } from "@/lib/professors";
import { OUTREACH_STATUS_LABELS, type OutreachStatus } from "@/lib/professors/constants";
import { LIMITS, rateLimit } from "@/lib/rate-limit";

/** CSV export of the user's outreach (SPEC §G.4). Only their own rows. */
export async function GET() {
  const ctx = await requireUser({ next: "/dashboard/professors" });
  const limit = await rateLimit("csv-export", ctx.user.id, LIMITS.csvExport);
  if (!limit.ok) return new Response("Too many exports. Try again later.", { status: 429 });
  const rows = await outreachForExport(ctx.user.id);
  // Neutralise spreadsheet formulas (CSV injection) and quote every cell.
  const cell = (v: unknown) => {
    let s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const header = ["Name", "University", "Country", "Department", "Research areas", "Status", "Priority", "Verified email", "Emails sent", "Last contacted (UTC)", "Follow-up (UTC)", "Next action", "Profile link"];
  const lines = rows.map((r) =>
    [
      r.name,
      r.university,
      r.country,
      r.department,
      r.areas.join("; "),
      OUTREACH_STATUS_LABELS[r.status as OutreachStatus] ?? r.status,
      r.priority,
      r.email,
      r.sentCount,
      r.lastContactedAt,
      r.followUpAt,
      r.nextAction,
      r.profileUrl,
    ]
      .map(cell)
      .join(","),
  );
  const csv = "﻿" + [header.map(cell).join(","), ...lines].join("\r\n");
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="outreach-${new Date().toISOString().slice(0, 10)}.csv"`,
      "cache-control": "no-store",
    },
  });
}
