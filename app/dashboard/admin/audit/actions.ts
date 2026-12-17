"use server";

import { auditActor, requireOwner } from "@/lib/auth/guards";
import { fail, ok, type ActionResult } from "@/lib/forms/result";
import { getRequestMeta } from "@/lib/request";
import { updateSettings } from "@/lib/settings";

/** Only the owner sets how long audit events are kept (BP §5.8). Blank keeps them forever; any whole number of days from 1 is allowed. */
export async function saveAuditRetentionAction(days: string): Promise<ActionResult> {
  const ctx = await requireOwner({ next: "/dashboard/admin/audit" });
  const v = String(days ?? "").trim();
  const n = v === "" ? null : Number(v);
  if (n !== null && (!Number.isInteger(n) || n < 1 || n > 36_500)) return fail("Use a whole number of days (1 or more), or leave it blank to keep everything.");
  await updateSettings({ auditRetentionDays: n }, auditActor(ctx), await getRequestMeta(), "audit.retention_update");
  return ok(undefined, n ? `Audit events older than ${n} day${n === 1 ? "" : "s"} are deleted daily.${n < 30 ? " Short periods remove security history quickly." : ""}` : "Audit events are kept forever.");
}
