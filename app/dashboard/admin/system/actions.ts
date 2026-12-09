"use server";

import { and, eq, ne } from "drizzle-orm";
import { after } from "next/server";
import { z } from "zod";
import { rotateMasterKey } from "@/lib/ai/rotate";
import { recordAudit } from "@/lib/audit";
import { FreshMfaRequiredError, assertFreshMfa, auditActor, requireAdmin, requireOwner, type AuthContext } from "@/lib/auth/guards";
import { db } from "@/lib/db";
import { cvVersions, documents, mailboxConnections, sessions } from "@/lib/db/schema";
import { fail, needsFreshMfa, ok, type ActionResult } from "@/lib/forms/result";
import { enqueueCvCompile, enqueueDocument, enqueueMailboxSync } from "@/lib/jobs/dispatch";
import { logger } from "@/lib/logger";
import { requestSync } from "@/lib/mailbox/sync";
import { getRequestMeta } from "@/lib/request";
import { updateSettings } from "@/lib/settings";

const PATH = "/dashboard/admin/system";
const uuid = z.string().uuid();

/** Retry a failed background job (BP §5.7). */
export async function retryJobAction(kind: "document" | "compile" | "mailbox", id: string): Promise<ActionResult> {
  const ctx = await requireAdmin({ next: PATH });
  if (!uuid.safeParse(id).success) return fail("Not found.");
  if (kind === "document") {
    const [d] = await db.select({ id: documents.id }).from(documents).where(eq(documents.id, id));
    if (!d) return fail("Not found.");
    await enqueueDocument(id);
  } else if (kind === "compile") {
    const [v] = await db.select({ id: cvVersions.id }).from(cvVersions).where(eq(cvVersions.id, id));
    if (!v) return fail("Not found.");
    await enqueueCvCompile(id);
  } else if (kind === "mailbox") {
    const [m] = await db.select({ userId: mailboxConnections.userId }).from(mailboxConnections).where(eq(mailboxConnections.id, id));
    if (!m || !(await requestSync(m.userId, id))) return fail("This mailbox can't sync now (disconnected, or already syncing).");
    await enqueueMailboxSync(id);
  } else return fail("Unknown job.");
  await recordAudit({ actor: auditActor(ctx), action: "admin.job_retry", targetType: kind, targetId: id, ...(await getRequestMeta()) });
  return ok(undefined, "Queued again.");
}

async function owner(): Promise<{ ctx: AuthContext } | { error: ActionResult<never> }> {
  const ctx = await requireOwner({ next: PATH });
  try {
    assertFreshMfa(ctx);
  } catch (error) {
    if (error instanceof FreshMfaRequiredError) return { error: needsFreshMfa() };
    throw error;
  }
  return { ctx };
}

export async function setMaintenanceAction(on: boolean): Promise<ActionResult> {
  const o = await owner();
  if ("error" in o) return o.error;
  await updateSettings({ maintenanceMode: Boolean(on) }, auditActor(o.ctx), await getRequestMeta(), on ? "system.maintenance_on" : "system.maintenance_off");
  return ok(undefined, on ? "Maintenance mode is on: only administrators can sign in." : "Maintenance mode is off.");
}

/** Sign everyone out except the owner's current session. */
export async function revokeAllSessionsAction(): Promise<ActionResult<{ revoked: number }>> {
  const o = await owner();
  if ("error" in o) return o.error;
  const r = await db.delete(sessions).where(and(ne(sessions.id, o.ctx.session.id))).returning({ id: sessions.id });
  await recordAudit({ actor: auditActor(o.ctx), action: "system.sessions_revoked", diff: { count: r.length }, ...(await getRequestMeta()) });
  return ok({ revoked: r.length }, `Signed out ${r.length} session${r.length === 1 ? "" : "s"}.`);
}

/** Re-seal every secret under the current master key (after KEY_ENCRYPTION_SECRET changed; see README). */
export async function rotateMasterKeyAction(): Promise<ActionResult> {
  const o = await owner();
  if ("error" in o) return o.error;
  const actor = auditActor(o.ctx);
  const meta = await getRequestMeta();
  after(async () => {
    try {
      const report = await rotateMasterKey();
      await recordAudit({ actor, action: "system.master_key_rotated", diff: report, ...meta });
    } catch (error) {
      logger.error({ err: error }, "master key rotation failed");
      await recordAudit({ actor, action: "system.master_key_rotation_failed", ...meta });
    }
  });
  return ok(undefined, "Re-sealing started. The result appears in the audit log.");
}
