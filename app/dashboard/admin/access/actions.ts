"use server";

import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { normalizeAllowlistPattern } from "@/lib/access/policy";
import { recordAudit } from "@/lib/audit";
import { auditActor, requireAdmin } from "@/lib/auth/guards";
import { createInvite } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { allowlistEntries, invites } from "@/lib/db/schema";
import { fail, ok, zodFieldErrors, type ActionResult } from "@/lib/forms/result";
import { getPublicOrigin, getRequestMeta } from "@/lib/request";
import { updateSettings } from "@/lib/settings";
import { accessFormSchema, allowlistFormSchema, featureFlagsSchema, inviteFormSchema } from "./schemas";

const PATH = "/dashboard/admin/access";

export async function saveAccessAction(input: unknown): Promise<ActionResult> {
  const ctx = await requireAdmin({ next: PATH });
  const parsed = accessFormSchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  await updateSettings(
    { accessMode: parsed.data.accessMode, maintenanceMode: parsed.data.maintenanceMode, maintenanceMessage: parsed.data.maintenanceMessage || null },
    auditActor(ctx),
    await getRequestMeta(),
    "settings.access_update",
  );
  return ok(undefined, "Saved. The change applies to everyone on their next request.");
}

export async function saveFeatureFlagsAction(input: unknown): Promise<ActionResult> {
  const ctx = await requireAdmin({ next: PATH });
  const parsed = featureFlagsSchema.safeParse(input);
  if (!parsed.success) return fail("Choose a state for every feature.");
  await updateSettings({ featureFlags: parsed.data }, auditActor(ctx), await getRequestMeta(), "settings.feature_flags_update");
  return ok(undefined, "Feature flags saved.");
}

export async function createInviteAction(input: unknown): Promise<ActionResult<{ link: string }>> {
  const ctx = await requireAdmin({ next: PATH });
  const parsed = inviteFormSchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  const { maxUses, expiresInDays, note } = parsed.data;
  const expiresAt = expiresInDays > 0 ? new Date(Date.now() + expiresInDays * 86_400_000) : null;
  const invite = await createInvite({ createdBy: ctx.user.id, maxUses, expiresAt, note: note || null });
  await recordAudit({
    actor: auditActor(ctx),
    action: "invite.created",
    targetType: "invite",
    targetId: invite.id,
    diff: { maxUses, expiresAt, note },
    ...(await getRequestMeta()),
  });
  return ok({ link: `${await getPublicOrigin()}/signup?invite=${encodeURIComponent(invite.code)}` });
}

export async function revokeInviteAction(inviteId: string): Promise<ActionResult> {
  const ctx = await requireAdmin({ next: PATH });
  if (!z.string().uuid().safeParse(inviteId).success) return fail("Unknown invite.");
  const updated = await db
    .update(invites)
    .set({ revokedAt: new Date() })
    .where(and(eq(invites.id, inviteId), isNull(invites.revokedAt)))
    .returning({ id: invites.id });
  if (!updated.length) return fail("That invite is already revoked.");
  await recordAudit({ actor: auditActor(ctx), action: "invite.revoked", targetType: "invite", targetId: inviteId, ...(await getRequestMeta()) });
  return ok(undefined);
}

export async function addAllowlistAction(input: unknown): Promise<ActionResult> {
  const ctx = await requireAdmin({ next: PATH });
  const parsed = allowlistFormSchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  const pattern = normalizeAllowlistPattern(parsed.data.pattern);
  if (!pattern) {
    return fail("Use an email (ada@uni.edu), a domain (uni.edu) or a wildcard (*.uni.edu).", { pattern: "Not a valid email or domain" });
  }
  const inserted = await db.insert(allowlistEntries).values({ pattern, createdBy: ctx.user.id }).onConflictDoNothing().returning({ id: allowlistEntries.id });
  if (!inserted.length) return fail("That entry is already on the allowlist.", { pattern: "Already listed" });
  await recordAudit({ actor: auditActor(ctx), action: "allowlist.added", targetType: "allowlist", targetId: inserted[0].id, diff: { pattern }, ...(await getRequestMeta()) });
  return ok(undefined, `Added ${pattern}.`);
}

export async function removeAllowlistAction(entryId: string): Promise<ActionResult> {
  const ctx = await requireAdmin({ next: PATH });
  if (!z.string().uuid().safeParse(entryId).success) return fail("Unknown entry.");
  const deleted = await db.delete(allowlistEntries).where(eq(allowlistEntries.id, entryId)).returning({ pattern: allowlistEntries.pattern });
  if (!deleted.length) return fail("That entry was already removed.");
  await recordAudit({ actor: auditActor(ctx), action: "allowlist.removed", targetType: "allowlist", targetId: entryId, diff: { pattern: deleted[0].pattern }, ...(await getRequestMeta()) });
  return ok(undefined);
}
