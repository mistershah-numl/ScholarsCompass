"use server";

import { auditActor, requireOwner } from "@/lib/auth/guards";
import { fail, ok, type ActionResult } from "@/lib/forms/result";
import { getRequestMeta } from "@/lib/request";
import { updateSettings } from "@/lib/settings";

/** Only the owner sets how long audit events are kept (BP §5.8). Blank keeps them forever; minimum 90 days. */
export async function saveAuditRetentionAction(days: string): Promise<ActionResult> {
  const ctx = await requireOwner({ next: "/dashboard/admin/audit" });
  const v = String(days ?? "").trim();
  const n = v === "" ? null : Number(v);
  if (n !== null && (!Number.isInteger(n) || n < 90 || n > 3650)) return fail("Use a whole number of days between 90 and 3650, or leave it blank to keep everything.");
  await updateSettings({ auditRetentionDays: n }, auditActor(ctx), await getRequestMeta(), "audit.retention_update");
  return ok(undefined, n ? `Audit events older than ${n} days are deleted daily.` : "Audit events are kept forever.");
}
