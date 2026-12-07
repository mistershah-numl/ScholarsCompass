"use server";

import { z } from "zod";
import { recordAudit } from "@/lib/audit";
import { auditActor, requireUser } from "@/lib/auth/guards";
import { fail, ok, zodFieldErrors, type ActionResult } from "@/lib/forms/result";
import { enqueueMailboxSync } from "@/lib/jobs/dispatch";
import {
  MailboxError,
  acceptSuggestion,
  deleteImported,
  disconnect,
  dismissSuggestion,
  findCorrectedEmail,
  getConnection,
  linkThread,
  searchProfessorsForLink,
  unlinkThread,
  updateConnection,
} from "@/lib/mailbox";
import { revokeAtProvider, wipedTokens } from "@/lib/mailbox/oauth";
import { scanSettingsSchema } from "@/lib/mailbox/schemas";
import { requestSync } from "@/lib/mailbox/sync";
import { ProfessorError, createPrivateProfessor, saveProfessor } from "@/lib/professors";
import { professorFormSchema } from "@/lib/professors/schemas";
import { LIMITS, rateLimit, retryMessage } from "@/lib/rate-limit";
import { getRequestMeta } from "@/lib/request";

const uuid = z.string().uuid();

function failure(error: unknown): ActionResult<never> {
  if (error instanceof MailboxError || error instanceof ProfessorError) return fail(error.message);
  throw error;
}

async function audit(ctx: Awaited<ReturnType<typeof requireUser>>, action: string, id: string, diff?: unknown) {
  await recordAudit({ actor: auditActor(ctx), action, targetType: "mailbox_connection", targetId: id, diff, ...(await getRequestMeta()) });
}

export async function updateScanSettingsAction(id: string, input: unknown): Promise<ActionResult<undefined>> {
  const ctx = await requireUser();
  if (!uuid.safeParse(id).success) return fail("Mailbox not found.");
  const parsed = scanSettingsSchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  try {
    await updateConnection(ctx.user.id, id, parsed.data);
    return ok(undefined, "Scan settings saved. They apply from the next sync.");
  } catch (error) {
    return failure(error);
  }
}

export async function syncNowAction(id: string): Promise<ActionResult<undefined>> {
  const ctx = await requireUser();
  if (!uuid.safeParse(id).success || !(await getConnection(ctx.user.id, id))) return fail("Mailbox not found.");
  const limit = await rateLimit("mailboxSync", ctx.user.id, LIMITS.mailboxSync);
  if (!limit.ok) return fail(retryMessage(limit));
  if (!(await requestSync(ctx.user.id, id))) return fail("A sync is already running, or the mailbox needs to be reconnected.");
  await enqueueMailboxSync(id);
  return ok(undefined, "Sync started. This page updates when it finishes.");
}

export async function disconnectAction(id: string): Promise<ActionResult<undefined>> {
  const ctx = await requireUser();
  if (!uuid.safeParse(id).success) return fail("Mailbox not found.");
  try {
    const conn = await getConnection(ctx.user.id, id);
    if (!conn) return fail("Mailbox not found.");
    if (conn.status !== "revoked") await revokeAtProvider(conn, ctx.settings);
    await disconnect(ctx.user.id, id, wipedTokens(ctx.user.id));
    await audit(ctx, "mailbox.disconnect", id, { provider: conn.provider });
    return ok(undefined, "Disconnected. Imported mail stays until you delete it.");
  } catch (error) {
    return failure(error);
  }
}

export async function deleteImportedAction(id: string, remove: boolean): Promise<ActionResult<{ threads: number }>> {
  const ctx = await requireUser();
  if (!uuid.safeParse(id).success) return fail("Mailbox not found.");
  try {
    const r = await deleteImported(ctx.user.id, id, remove);
    await audit(ctx, remove ? "mailbox.remove" : "mailbox.delete_imported", id, { threads: r.threads });
    return ok(r, `Deleted ${r.threads} imported email thread${r.threads === 1 ? "" : "s"}.`);
  } catch (error) {
    return failure(error);
  }
}

export async function acceptSuggestionAction(threadId: string): Promise<ActionResult<undefined>> {
  const ctx = await requireUser();
  if (!uuid.safeParse(threadId).success) return fail("Not found.");
  try {
    await acceptSuggestion(ctx.user.id, threadId);
    return ok(undefined, "Status updated.");
  } catch (error) {
    return failure(error);
  }
}

export async function dismissSuggestionAction(threadId: string): Promise<ActionResult<undefined>> {
  const ctx = await requireUser();
  if (!uuid.safeParse(threadId).success) return fail("Not found.");
  try {
    await dismissSuggestion(ctx.user.id, threadId);
    return ok(undefined, "Dismissed.");
  } catch (error) {
    return failure(error);
  }
}

export async function linkThreadAction(threadId: string, professorId: string): Promise<ActionResult<undefined>> {
  const ctx = await requireUser();
  if (!uuid.safeParse(threadId).success || !uuid.safeParse(professorId).success) return fail("Not found.");
  try {
    await linkThread(ctx.user.id, threadId, professorId);
    return ok(undefined, "Linked. The emails are now on their outreach timeline.");
  } catch (error) {
    return failure(error);
  }
}

export async function unlinkThreadAction(threadId: string): Promise<ActionResult<undefined>> {
  const ctx = await requireUser();
  if (!uuid.safeParse(threadId).success) return fail("Not found.");
  try {
    await unlinkThread(ctx.user.id, threadId);
    return ok(undefined, "Unlinked.");
  } catch (error) {
    return failure(error);
  }
}

export async function findCorrectedEmailAction(threadId: string): Promise<ActionResult<{ email: string | null }>> {
  const ctx = await requireUser();
  if (!uuid.safeParse(threadId).success) return fail("Not found.");
  const limit = await rateLimit("fetchDetails", ctx.user.id, LIMITS.fetchDetails);
  if (!limit.ok) return fail(retryMessage(limit));
  try {
    const r = await findCorrectedEmail(ctx.user.id, threadId);
    return ok({ email: r?.email ?? null }, r ? `Their page lists ${r.email}.` : "Their page shows no other address.");
  } catch (error) {
    return failure(error);
  }
}

export async function searchLinkCandidatesAction(q: string): Promise<ActionResult<{ id: string; fullName: string; university: string; own: boolean }[]>> {
  const ctx = await requireUser();
  const query = String(q ?? "").trim().slice(0, 100);
  if (query.length < 2) return ok([]);
  const rows = await searchProfessorsForLink(ctx.user.id, query);
  return ok(rows.map((r) => ({ id: r.id, fullName: r.fullName, university: r.university, own: r.visibility === "private" })));
}

/** "Add as professor" from an unmatched thread: create the private record, then link the thread to it. */
export async function createProfessorFromThreadAction(threadId: string, input: unknown): Promise<ActionResult<{ id: string }>> {
  const ctx = await requireUser();
  if (!uuid.safeParse(threadId).success) return fail("Not found.");
  const parsed = professorFormSchema.safeParse(input);
  if (!parsed.success) return fail("Check the highlighted fields.", zodFieldErrors(parsed.error.issues));
  try {
    const r = await createPrivateProfessor(ctx.user.id, parsed.data);
    await saveProfessor(ctx.user.id, r.id);
    await linkThread(ctx.user.id, threadId, r.id);
    return ok({ id: r.id }, "Added and linked to the imported emails.");
  } catch (error) {
    return failure(error);
  }
}
