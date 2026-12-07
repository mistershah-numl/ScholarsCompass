import "server-only";
import { listChatThreads, listMessages } from "@/lib/chat";
import { CHAT_SUGGESTIONS, type ChatScope } from "@/lib/chat/constants";
import { ChatPanel } from "./chat-panel";

/** Server wrapper: the user's chats about one entity, the most recent one open. */
export async function EntityChat({ userId, scope, entityId, webLookup }: { userId: string; scope: Exclude<ChatScope, "coach">; entityId: string; webLookup?: { cost: number | null } }) {
  const threads = await listChatThreads(userId, scope, entityId);
  const first = threads[0] ?? null;
  const messages = first ? await listMessages(userId, first.id) : [];
  return <ChatPanel scope={scope} entityId={entityId} threads={threads} initialThreadId={first?.id ?? null} initialMessages={messages} suggestions={CHAT_SUGGESTIONS[scope]} allowNotes webLookup={webLookup} />;
}
