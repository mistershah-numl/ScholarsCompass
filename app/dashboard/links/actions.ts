"use server";

import { z } from "zod";
import { requireUser } from "@/lib/auth/guards";
import { fail, ok, type ActionResult } from "@/lib/forms/result";
import { LinkError, addLink, removeLink, searchLinkable, setHighlight } from "@/lib/links";
import { LINK_TYPES, type LinkType } from "@/lib/links/constants";

const ref = z.object({ type: z.enum(LINK_TYPES), id: z.string().uuid() });

export async function addLinkAction(from: unknown, to: unknown): Promise<ActionResult> {
  const ctx = await requireUser();
  const a = ref.safeParse(from);
  const b = ref.safeParse(to);
  if (!a.success || !b.success) return fail("Not found.");
  try {
    await addLink(ctx.user.id, a.data, b.data);
    return ok(undefined, "Linked.");
  } catch (error) {
    if (error instanceof LinkError) return fail(error.message);
    throw error;
  }
}

export async function removeLinkAction(linkId: string): Promise<ActionResult> {
  const ctx = await requireUser();
  if (!z.string().uuid().safeParse(linkId).success) return fail("Not found.");
  await removeLink(ctx.user.id, linkId);
  return ok(undefined, "Link removed.");
}

export async function setHighlightAction(linkId: string, highlight: boolean): Promise<ActionResult> {
  const ctx = await requireUser();
  if (!z.string().uuid().safeParse(linkId).success) return fail("Not found.");
  await setHighlight(ctx.user.id, linkId, Boolean(highlight));
  return ok(undefined);
}

export async function searchLinkableAction(type: LinkType, q: string): Promise<ActionResult<{ id: string; title: string }[]>> {
  const ctx = await requireUser();
  if (!LINK_TYPES.includes(type)) return fail("Not found.");
  const query = String(q ?? "").slice(0, 100);
  return ok(await searchLinkable(ctx.user.id, type, query));
}
