import { featureAllowed } from "@/lib/access/features";
import { requireUser } from "@/lib/auth/guards";
import { logger } from "@/lib/logger";
import { PlanError, proofUrl, submitProof } from "@/lib/plans";
import { proofSchema } from "@/lib/plans/schemas";
import { LIMITS, rateLimit, retryMessage } from "@/lib/rate-limit";
import { isStorageConfigured } from "@/lib/storage";

const UUID = /^[0-9a-f-]{36}$/i;

/** View a proof: its owner, or an administrator (SPEC §M.3, §M.4). Signed link, 5 minutes. */
export async function GET(_request: Request, ctx: RouteContext<"/api/payments/[id]/proof">) {
  const auth = await requireUser();
  const { id } = await ctx.params;
  if (!UUID.test(id)) return new Response("Not found", { status: 404 });
  const url = await proofUrl(id, auth.isAdmin ? null : auth.user.id);
  if (!url) return new Response("Not found", { status: 404 });
  return new Response(null, { status: 302, headers: { location: url, "cache-control": "no-store", "referrer-policy": "no-referrer" } });
}

/** Submit the proof of payment (multipart). Rate-limited. */
export async function POST(request: Request, ctx: RouteContext<"/api/payments/[id]/proof">) {
  const auth = await requireUser();
  const { id } = await ctx.params;
  if (!UUID.test(id)) return Response.json({ error: "Not found." }, { status: 404 });
  if (!featureAllowed(auth.settings.featureFlags, "payments", auth.isAdmin)) return Response.json({ error: "Payments are turned off on this site." }, { status: 403 });
  if (!isStorageConfigured()) return Response.json({ error: "File storage is not set up, so proofs can't be uploaded yet." }, { status: 503 });
  const limit = await rateLimit("proof", auth.user.id, LIMITS.proof);
  if (!limit.ok) return Response.json({ error: retryMessage(limit) }, { status: 429 });
  const form = await request.formData().catch(() => null);
  if (!form) return Response.json({ error: "Invalid request." }, { status: 400 });
  const parsed = proofSchema.safeParse(Object.fromEntries([...form.entries()].filter(([k]) => k !== "proof")));
  if (!parsed.success) return Response.json({ error: "Check the highlighted fields.", fieldErrors: Object.fromEntries(parsed.error.issues.map((i) => [i.path.join("."), i.message])) }, { status: 400 });
  const file = form.get("proof");
  try {
    const p = await submitProof(auth.user.id, id, { ...parsed.data, proof: file instanceof File && file.size ? { bytes: new Uint8Array(await file.arrayBuffer()) } : null });
    return Response.json({ id: p.id, status: p.status });
  } catch (error) {
    if (error instanceof PlanError) return Response.json({ error: error.message }, { status: 400 });
    logger.error({ err: error }, "proof submission failed");
    return Response.json({ error: "The submission failed. Try again." }, { status: 500 });
  }
}
