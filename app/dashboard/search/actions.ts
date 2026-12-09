"use server";

import { requireUser } from "@/lib/auth/guards";
import { ok, type ActionResult } from "@/lib/forms/result";
import { LIMITS, rateLimit } from "@/lib/rate-limit";
import { globalSearch, type SearchHit } from "@/lib/search";

export async function globalSearchAction(q: string): Promise<ActionResult<SearchHit[]>> {
  const ctx = await requireUser();
  const limit = await rateLimit("search", ctx.user.id, LIMITS.search);
  if (!limit.ok) return ok([]);
  return ok(await globalSearch(ctx, String(q ?? "")));
}
