"use server";

import { z } from "zod";
import { recordAudit } from "@/lib/audit";
import { auditActor, requireUser } from "@/lib/auth/guards";
import { fail, ok, type ActionResult } from "@/lib/forms/result";
import { MAX_IMPORT_ROWS, importRows, type ImportReport } from "@/lib/import";
import { LIMITS, rateLimit, retryMessage } from "@/lib/rate-limit";
import { getRequestMeta } from "@/lib/request";

const rowsSchema = z.array(z.record(z.string().max(60), z.string().max(5000))).min(1).max(MAX_IMPORT_ROWS);

export async function importRowsAction(kind: "opportunities" | "professors", rows: unknown): Promise<ActionResult<ImportReport>> {
  const ctx = await requireUser({ next: "/dashboard/import" });
  if (kind !== "opportunities" && kind !== "professors") return fail("Pick what to import.");
  const parsed = rowsSchema.safeParse(rows);
  if (!parsed.success) return fail(`Send between 1 and ${MAX_IMPORT_ROWS} rows.`);
  const limit = await rateLimit("import", ctx.user.id, LIMITS.import);
  if (!limit.ok) return fail(retryMessage(limit));
  const report = await importRows(ctx.user.id, kind, parsed.data);
  await recordAudit({ actor: auditActor(ctx), action: "import.csv", diff: { kind, created: report.created, merged: report.merged, skipped: report.skipped.length }, ...(await getRequestMeta()) });
  return ok(report, `${report.created} created, ${report.merged} matched existing items, ${report.skipped.length} skipped.`);
}
