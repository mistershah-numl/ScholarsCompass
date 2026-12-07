import { notFound } from "next/navigation";
import { recordAudit } from "@/lib/audit";
import { auditActor, requireAdmin } from "@/lib/auth/guards";
import { PlanError, saveAccount } from "@/lib/plans";
import { accountFormSchema } from "@/lib/plans/schemas";
import { getRequestMeta } from "@/lib/request";

/** Create or edit a receiving account, with an optional QR image (multipart). Admins only. */
export async function POST(request: Request) {
  const ctx = await requireAdmin().catch(() => notFound());
  const form = await request.formData().catch(() => null);
  if (!form) return Response.json({ error: "Invalid request." }, { status: 400 });
  const raw = Object.fromEntries([...form.entries()].filter(([k]) => k !== "qr" && k !== "id"));
  const parsed = accountFormSchema.safeParse({ ...raw, active: form.get("active") === "1" });
  if (!parsed.success) return Response.json({ error: "Check the fields: a label is required." }, { status: 400 });
  const id = String(form.get("id") ?? "");
  const qr = form.get("qr");
  try {
    const d = parsed.data;
    const saved = await saveAccount(
      /^[0-9a-f-]{36}$/i.test(id) ? id : null,
      { label: d.label, bankName: d.bankName || null, accountTitle: d.accountTitle || null, accountNumber: d.accountNumber || null, iban: d.iban || null, wallet: d.wallet || null, instructions: d.instructions || null, active: d.active, sortOrder: d.sortOrder },
      qr instanceof File && qr.size ? new Uint8Array(await qr.arrayBuffer()) : null,
    );
    await recordAudit({ actor: auditActor(ctx), action: "payments.account_saved", targetType: "receiving_account", targetId: saved, ...(await getRequestMeta()) });
    return Response.json({ id: saved });
  } catch (error) {
    if (error instanceof PlanError) return Response.json({ error: error.message }, { status: 400 });
    throw error;
  }
}
