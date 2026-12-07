"use server";

import { z } from "zod";
import { featureAllowed, featureOffMessage } from "@/lib/access/features";
import { requireUser } from "@/lib/auth/guards";
import { ChatError, createThread, decideProposal, deleteThread, listChatThreads, listMessages, pinThread, rateMessage, renameThread, saveAnswerAsNote, type Message, type Thread } from "@/lib/chat";
import { CHAT_SCOPES, COACH_MODES, type ChatScope, type CoachMode } from "@/lib/chat/constants";
import { contextMarkdown, type ContextSection } from "@/lib/chat/context";
import { chatContext } from "@/lib/chat/tools";
import { attachableDocuments } from "@/lib/documents";
import { fail, ok, type ActionResult } from "@/lib/forms/result";

const uuid = z.string().uuid();

function failure(error: unknown): ActionResult<never> {
  if (error instanceof ChatError) return fail(error.message);
  throw error;
}

export async function listThreadsAction(scope: ChatScope, entityId: string | null): Promise<ActionResult<Thread[]>> {
  const ctx = await requireUser();
  if (!CHAT_SCOPES.includes(scope) || (entityId !== null && !uuid.safeParse(entityId).success)) return fail("Not found.");
  return ok(await listChatThreads(ctx.user.id, scope, entityId));
}

export async function newThreadAction(scope: ChatScope, entityId: string | null, mode?: CoachMode | "opportunity" | "professor" | null): Promise<ActionResult<Thread>> {
  const ctx = await requireUser();
  const modeOk = !mode || (scope === "coach" ? (COACH_MODES as readonly string[]).includes(mode) : scope === "application" && (mode === "opportunity" || mode === "professor"));
  if (!CHAT_SCOPES.includes(scope) || (entityId !== null && !uuid.safeParse(entityId).success) || !modeOk) return fail("Not found.");
  const flag = scope === "coach" ? "coach" : "contextual_chat";
  if (!featureAllowed(ctx.settings.featureFlags, flag, ctx.isAdmin)) return fail(featureOffMessage(ctx.settings.featureFlags, flag));
  try {
    return ok(await createThread(ctx.user.id, scope, entityId, mode ?? null));
  } catch (error) {
    return failure(error);
  }
}

export async function loadMessagesAction(threadId: string): Promise<ActionResult<Message[]>> {
  const ctx = await requireUser();
  if (!uuid.safeParse(threadId).success) return fail("Not found.");
  try {
    return ok(await listMessages(ctx.user.id, threadId));
  } catch (error) {
    return failure(error);
  }
}

export async function renameThreadAction(threadId: string, title: string): Promise<ActionResult<undefined>> {
  const ctx = await requireUser();
  if (!uuid.safeParse(threadId).success) return fail("Not found.");
  try {
    await renameThread(ctx.user.id, threadId, String(title ?? ""));
    return ok(undefined, "Renamed.");
  } catch (error) {
    return failure(error);
  }
}

export async function pinThreadAction(threadId: string, pinned: boolean): Promise<ActionResult<undefined>> {
  const ctx = await requireUser();
  if (!uuid.safeParse(threadId).success) return fail("Not found.");
  await pinThread(ctx.user.id, threadId, Boolean(pinned));
  return ok(undefined);
}

export async function deleteThreadAction(threadId: string): Promise<ActionResult<undefined>> {
  const ctx = await requireUser();
  if (!uuid.safeParse(threadId).success) return fail("Not found.");
  await deleteThread(ctx.user.id, threadId);
  return ok(undefined, "Chat deleted.");
}

export async function rateMessageAction(messageId: string, rating: -1 | 0 | 1): Promise<ActionResult<undefined>> {
  const ctx = await requireUser();
  if (!uuid.safeParse(messageId).success || ![-1, 0, 1].includes(rating)) return fail("Not found.");
  try {
    await rateMessage(ctx.user.id, messageId, rating);
    return ok(undefined, "Thanks for the feedback.");
  } catch (error) {
    return failure(error);
  }
}

export async function decideProposalAction(messageId: string, proposalId: string, apply: boolean): Promise<ActionResult<{ href?: string }>> {
  const ctx = await requireUser();
  if (!uuid.safeParse(messageId).success || !uuid.safeParse(proposalId).success) return fail("Not found.");
  try {
    const r = await decideProposal(ctx.user.id, messageId, proposalId, Boolean(apply));
    return ok({ href: r.href }, r.message);
  } catch (error) {
    return failure(error);
  }
}

export async function saveAnswerAsNoteAction(messageId: string): Promise<ActionResult<undefined>> {
  const ctx = await requireUser();
  if (!uuid.safeParse(messageId).success) return fail("Not found.");
  try {
    await saveAnswerAsNote(ctx.user.id, messageId);
    return ok(undefined, "Saved to your notes.");
  } catch (error) {
    return failure(error);
  }
}

/** Copy Context (SPEC §H.5): sections the user can untick before copying. */
export async function copyContextAction(scope: ChatScope, entityId: string | null, mode?: string | null): Promise<ActionResult<{ title: string; sections: ContextSection[]; full: string }>> {
  const ctx = await requireUser();
  if (!CHAT_SCOPES.includes(scope) || (entityId !== null && !uuid.safeParse(entityId).success)) return fail("Not found.");
  const c = await chatContext(ctx.user.id, scope, entityId, mode === "opportunity" || mode === "professor" ? mode : null);
  if (!c) return fail("This item is not available.");
  return ok({ title: c.title, sections: c.sections, full: contextMarkdown(c) });
}

/** Documents the paperclip can attach (the user's own, with text). */
export async function attachableDocumentsAction(): Promise<ActionResult<{ id: string; name: string; category: string }[]>> {
  const ctx = await requireUser();
  return ok(await attachableDocuments(ctx.user.id));
}
