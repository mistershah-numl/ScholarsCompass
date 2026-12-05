"use server";

import { z } from "zod";
import { requireUser } from "@/lib/auth/guards";
import { ok, fail, type ActionResult } from "@/lib/forms/result";
import { markNotificationsRead } from "@/lib/notifications";

/** Mark one notification (or all, without an id) as read. Scoped to the signed-in user. */
export async function markReadAction(id?: string): Promise<ActionResult> {
  const ctx = await requireUser({ next: "/dashboard/notifications" });
  if (id !== undefined && !z.string().uuid().safeParse(id).success) return fail("Unknown notification.");
  await markNotificationsRead(ctx.user.id, id);
  return ok(undefined);
}
