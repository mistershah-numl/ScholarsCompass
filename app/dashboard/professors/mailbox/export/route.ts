import { requireUser } from "@/lib/auth/guards";
import { mailboxCsv, mailboxWorkbook } from "@/lib/mailbox/export";
import { getConnection } from "@/lib/mailbox";
import { LIMITS, rateLimit } from "@/lib/rate-limit";

/** XLSX or CSV export of imported outreach (BP §6A.3). Only the user's own mailboxes. */
export async function GET(request: Request) {
  const ctx = await requireUser({ next: "/dashboard/professors/mailbox" });
  const limit = await rateLimit("csv-export", ctx.user.id, LIMITS.csvExport);
  if (!limit.ok) return new Response("Too many exports. Try again later.", { status: 429 });
  const url = new URL(request.url);
  const format = url.searchParams.get("format") === "csv" ? "csv" : "xlsx";
  const c = url.searchParams.get("connection");
  const connectionId = c && /^[0-9a-f-]{36}$/i.test(c) && (await getConnection(ctx.user.id, c)) ? c : undefined;
  const stamp = new Date().toISOString().slice(0, 10);
  if (format === "csv") {
    return new Response(await mailboxCsv(ctx.user.id, connectionId), {
      headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="mailbox-outreach-${stamp}.csv"`, "cache-control": "no-store" },
    });
  }
  const buf = await mailboxWorkbook(ctx.user.id, connectionId);
  return new Response(new Uint8Array(buf), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="mailbox-outreach-${stamp}.xlsx"`,
      "cache-control": "no-store",
    },
  });
}
