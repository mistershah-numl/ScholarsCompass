"use server";

import { requireUser } from "@/lib/auth/guards";
import { ok, type ActionResult } from "@/lib/forms/result";
import { savePreferences } from "@/lib/profile";

/** Remember the workspace divider per user (SPEC §L.1). */
export async function saveSplitAction(percent: number): Promise<ActionResult> {
  const ctx = await requireUser();
  const p = Math.round(Number(percent));
  if (!Number.isFinite(p)) return ok(undefined);
  await savePreferences(ctx.user.id, { workspaceSplit: Math.min(75, Math.max(25, p)) });
  return ok(undefined);
}
