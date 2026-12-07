import { z } from "zod";
import { requireUser } from "@/lib/auth/guards";
import { featureAllowed, featureOffMessage } from "@/lib/access/features";
import { ChatError, getThread, runTurn, type TurnEvent } from "@/lib/chat";
import { CHAT_MESSAGE_MAX } from "@/lib/chat/constants";
import { logger } from "@/lib/logger";
import { LIMITS, rateLimit, retryMessage } from "@/lib/rate-limit";

const bodySchema = z.object({ text: z.string().max(CHAT_MESSAGE_MAX).optional(), regenerate: z.boolean().optional(), webLookup: z.boolean().optional(), documentIds: z.array(z.string().uuid()).max(3).optional() });

/**
 * One chat turn, streamed as newline-delimited JSON events (SPEC §H.4). Closing the
 * request (Stop) aborts the model call; what was generated is kept and charged.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/chat/[threadId]">) {
  const auth = await requireUser();
  const { threadId } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(threadId)) return Response.json({ error: "Not found." }, { status: 404 });
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid request." }, { status: 400 });
  const thread = await getThread(auth.user.id, threadId);
  if (!thread) return Response.json({ error: "Not found." }, { status: 404 });
  const flag = thread.scope === "coach" ? "coach" : "contextual_chat";
  if (!featureAllowed(auth.settings.featureFlags, flag, auth.isAdmin)) return Response.json({ error: featureOffMessage(auth.settings.featureFlags, flag) }, { status: 403 });
  if (parsed.data.webLookup && !featureAllowed(auth.settings.featureFlags, "chat_web_lookup", auth.isAdmin)) parsed.data.webLookup = false;
  const limit = await rateLimit("chat", auth.user.id, LIMITS.chat);
  if (!limit.ok) return Response.json({ error: retryMessage(limit) }, { status: 429 });

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: TurnEvent) => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(e)}\n`));
        } catch {
          /* the client went away */
        }
      };
      try {
        await runTurn(auth.user.id, threadId, parsed.data, request.signal, send);
      } catch (error) {
        if (error instanceof ChatError) send({ type: "error", message: error.message, code: "other" });
        else {
          logger.error({ err: error }, "chat route failed");
          send({ type: "error", message: "Something went wrong. Nothing was charged.", code: "other" });
        }
      } finally {
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      }
    },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" } });
}
