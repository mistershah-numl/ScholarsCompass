"use client";

import { Check, Copy, NotebookPen, Paperclip, Plus, RefreshCw, Send, Square, ThumbsDown, ThumbsUp, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Markdown } from "@/components/markdown";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import type { Message, Thread, TurnEvent } from "@/lib/chat";
import { CHAT_MAX_ATTACHMENTS, CHAT_MESSAGE_MAX, type ChatScope, type Proposal, type ToolNote } from "@/lib/chat/constants";
import { formatCredits } from "@/lib/credits/constants";
import {
  attachableDocumentsAction,
  decideProposalAction,
  deleteThreadAction,
  loadMessagesAction,
  newThreadAction,
  rateMessageAction,
  saveAnswerAsNoteAction,
} from "@/app/dashboard/chat/actions";

type Pending = { text: string; tools: ToolNote[] } | null;

function costLabel(m: Message): string {
  const parts = [m.model ?? ""];
  if (m.keySource === "user") parts.push("your key");
  else if (m.credits && Number(m.credits) > 0) parts.push(`${formatCredits(Number(m.credits))} credit${Number(m.credits) === 1 ? "" : "s"}`);
  if (m.status === "stopped") parts.push("stopped");
  return parts.filter(Boolean).join(" · ");
}

/**
 * Chat bound to one entity or a Coach thread (SPEC §H, §I). Answers stream in as
 * they are written; Stop cancels and keeps what was written.
 */
export function ChatPanel({
  scope,
  entityId,
  threads: initialThreads,
  initialThreadId,
  initialMessages,
  suggestions,
  allowNotes,
  showThreadPicker = true,
  onThreadsChanged,
  webLookup,
  mode,
}: {
  scope: ChatScope;
  entityId: string | null;
  threads: Thread[];
  initialThreadId: string | null;
  initialMessages: Message[];
  suggestions: string[];
  allowNotes: boolean;
  showThreadPicker?: boolean;
  onThreadsChanged?: () => void;
  /** Offered when the site allows it; the cost is shown before the user turns it on. */
  webLookup?: { cost: number | null };
  /** For the workspace chat: which kind of target it is about. */
  mode?: "opportunity" | "professor";
}) {
  const router = useRouter();
  const [threads, setThreads] = useState(initialThreads);
  const [threadId, setThreadId] = useState<string | null>(initialThreadId);
  const [messages, setMessages] = useState<Message[]>(initialMessages);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState<Pending>(null);
  const [error, setError] = useState<{ text: string; code?: string } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [lookup, setLookup] = useState(false);
  const [attached, setAttached] = useState<{ id: string; name: string }[]>([]);
  const [picker, setPicker] = useState<{ id: string; name: string; category: string }[] | null>(null);
  const [busy, startBusy] = useTransition();
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const streaming = pending !== null;

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages, pending?.text]);

  async function reload(id: string) {
    const r = await loadMessagesAction(id);
    if (r.ok) setMessages(r.data);
  }

  async function ensureThread(): Promise<string | null> {
    if (threadId) return threadId;
    const r = await newThreadAction(scope, entityId, mode ?? null);
    if (!r.ok) {
      setError({ text: r.error });
      return null;
    }
    setThreads((t) => [r.data, ...t]);
    setThreadId(r.data.id);
    onThreadsChanged?.();
    return r.data.id;
  }

  async function send(body: { text?: string; regenerate?: boolean; webLookup?: boolean; documentIds?: string[] }) {
    setError(null);
    setNote(null);
    const id = await ensureThread();
    if (!id) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setPending({ text: "", tools: [] });
    if (body.regenerate) setMessages((m) => (m[m.length - 1]?.role === "assistant" ? m.slice(0, -1) : m));
    try {
      const res = await fetch(`/api/chat/${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: controller.signal });
      if (!res.ok || !res.body) {
        const j = (await res.json().catch(() => null)) as { error?: string } | null;
        setError({ text: j?.error ?? "The chat is not available right now." });
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          const e = JSON.parse(line) as TurnEvent;
          if (e.type === "user") setMessages((m) => [...m, e.message]);
          else if (e.type === "text") setPending((p) => (p ? { ...p, text: p.text + e.text } : p));
          else if (e.type === "tool") setPending((p) => (p ? { ...p, tools: [...p.tools, e.note] } : p));
          else if (e.type === "done") setMessages((m) => [...m, e.message]);
          else if (e.type === "error") setError({ text: e.message, code: e.code });
        }
      }
    } catch (err) {
      if ((err as { name?: string }).name !== "AbortError") setError({ text: "The connection was interrupted." });
      else {
        // The server keeps what was written before Stop; fetch it once it has been saved.
        setTimeout(() => void reload(id), 1200);
      }
    } finally {
      abortRef.current = null;
      setPending(null);
    }
  }

  function submit() {
    const text = draft.trim();
    if (!text || streaming) return;
    setDraft("");
    void send({ text, webLookup: lookup, documentIds: attached.map((a) => a.id) });
    setAttached([]);
  }

  const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant");

  return (
    <div className="grid min-h-0 gap-3">
      {showThreadPicker ? (
        <div className="flex flex-wrap items-center gap-2">
          {threads.length ? (
            <>
              <label htmlFor={`thread-${scope}`} className="sr-only">
                Chat
              </label>
              <NativeSelect
                id={`thread-${scope}`}
                value={threadId ?? ""}
                disabled={streaming}
                onChange={(e) => {
                  const id = e.target.value;
                  setThreadId(id);
                  setMessages([]);
                  void reload(id);
                }}
              >
                {threads.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </NativeSelect>
            </>
          ) : null}
          <Button
            variant="outline"
            size="sm"
            disabled={streaming || busy}
            onClick={() =>
              startBusy(async () => {
                const r = await newThreadAction(scope, entityId, mode ?? null);
                if (!r.ok) return setError({ text: r.error });
                setThreads((t) => [r.data, ...t]);
                setThreadId(r.data.id);
                setMessages([]);
              })
            }
          >
            <Plus aria-hidden="true" /> New chat
          </Button>
          {threadId ? (
            <Button
              variant="ghost"
              size="sm"
              disabled={streaming || busy}
              aria-label="Delete this chat"
              onClick={() => {
                if (!window.confirm("Delete this chat?")) return;
                startBusy(async () => {
                  await deleteThreadAction(threadId);
                  const rest = threads.filter((t) => t.id !== threadId);
                  setThreads(rest);
                  setThreadId(rest[0]?.id ?? null);
                  setMessages([]);
                  if (rest[0]) await reload(rest[0].id);
                });
              }}
            >
              <Trash2 aria-hidden="true" />
            </Button>
          ) : null}
        </div>
      ) : null}

      <div className="grid max-h-[60svh] min-h-48 content-start gap-4 overflow-y-auto rounded-xl border p-4" aria-live="polite" aria-busy={streaming}>
        {messages.length === 0 && !streaming ? (
          <div className="grid gap-2 text-sm text-muted-foreground">
            <p>Ask anything. Answers use this page, your profile and your saved items; changes are only made when you click Apply.</p>
            <div className="flex flex-wrap gap-2">
              {suggestions.map((s) => (
                <button key={s} type="button" className="rounded-full border px-3 py-1 text-left text-xs hover:bg-muted" onClick={() => void send({ text: s })}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {messages.map((m) =>
          m.role === "user" ? (
            <div key={m.id} className="ml-auto grid max-w-[85%] gap-1 rounded-xl bg-muted px-3 py-2 text-sm whitespace-pre-wrap">
              {m.content}
              {m.parts.attachments?.length ? <span className="text-xs text-muted-foreground">📎 {m.parts.attachments.map((a) => a.name).join(", ")}</span> : null}
            </div>
          ) : (
            <AssistantMessage
              key={m.id}
              message={m}
              isLast={m.id === lastAssistant?.id}
              allowNotes={allowNotes}
              disabled={streaming}
              onRegenerate={() => void send({ regenerate: true })}
              onChanged={(text) => {
                setNote(text);
                if (threadId) void reload(threadId);
                router.refresh();
              }}
            />
          ),
        )}
        {pending ? (
          <div className="grid gap-2">
            {pending.tools.map((t, i) => (
              <p key={i} className="text-xs text-muted-foreground">
                {t.ok ? "✓" : "✗"} {t.label}
              </p>
            ))}
            {pending.text ? <Markdown>{pending.text}</Markdown> : <p className="text-sm text-muted-foreground">Thinking…</p>}
          </div>
        ) : null}
        <div ref={endRef} />
      </div>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error.text}{" "}
          {error.code === "credits" ? (
            <>
              <Link href="/dashboard/plans" className="underline underline-offset-4">
                Plans
              </Link>{" "}
              ·{" "}
              <Link href="/dashboard/settings/api-keys" className="underline underline-offset-4">
                API keys
              </Link>
            </>
          ) : null}
        </p>
      ) : null}
      {note ? (
        <p role="status" className="text-sm">
          {note}
        </p>
      ) : null}

      <form
        className="grid gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label htmlFor={`chat-input-${scope}`} className="sr-only">
          Message
        </label>
        <Textarea
          id={`chat-input-${scope}`}
          rows={3}
          maxLength={CHAT_MESSAGE_MAX}
          value={draft}
          placeholder="Ask a question…"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
        />
        {attached.length ? (
          <ul className="flex flex-wrap gap-1.5" aria-label="Attached documents">
            {attached.map((a) => (
              <li key={a.id} className="flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs">
                {a.name}
                <button type="button" aria-label={`Remove ${a.name}`} onClick={() => setAttached((x) => x.filter((y) => y.id !== a.id))}>
                  <X className="size-3" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {picker ? (
          <div className="grid max-h-48 gap-1 overflow-y-auto rounded-lg border p-2 text-sm">
            {picker.length ? (
              picker.map((d) => (
                <label key={d.id} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="size-4 accent-[var(--primary)]"
                    checked={attached.some((a) => a.id === d.id)}
                    disabled={!attached.some((a) => a.id === d.id) && attached.length >= CHAT_MAX_ATTACHMENTS}
                    onChange={(e) => setAttached((x) => (e.target.checked ? [...x, { id: d.id, name: d.name }] : x.filter((y) => y.id !== d.id)))}
                  />
                  {d.name}
                </label>
              ))
            ) : (
              <p className="text-muted-foreground">
                No documents with text yet.{" "}
                <Link href="/dashboard/documents" className="underline underline-offset-4">
                  Upload one
                </Link>
                .
              </p>
            )}
          </div>
        ) : null}
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label="Attach documents"
              aria-expanded={picker !== null}
              title={`Attach up to ${CHAT_MAX_ATTACHMENTS} of your documents`}
              onClick={async () => {
                if (picker) return setPicker(null);
                const r = await attachableDocumentsAction();
                setPicker(r.ok ? r.data : []);
              }}
            >
              <Paperclip aria-hidden="true" />
            </Button>
            <span>Enter to send, Shift+Enter for a new line.</span>
            {webLookup ? (
              <label className="flex items-center gap-1.5">
                <input type="checkbox" className="size-3.5 accent-[var(--primary)]" checked={lookup} onChange={(e) => setLookup(e.target.checked)} />
                Allow one web lookup{webLookup.cost ? ` (${formatCredits(webLookup.cost)} credit${webLookup.cost === 1 ? "" : "s"})` : ""}
              </label>
            ) : null}
          </div>
          {streaming ? (
            <Button type="button" variant="outline" onClick={() => abortRef.current?.abort()}>
              <Square aria-hidden="true" /> Stop
            </Button>
          ) : (
            <Button type="submit" disabled={!draft.trim()}>
              <Send aria-hidden="true" /> Send
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}

function AssistantMessage({
  message: m,
  isLast,
  allowNotes,
  disabled,
  onRegenerate,
  onChanged,
}: {
  message: Message;
  isLast: boolean;
  allowNotes: boolean;
  disabled: boolean;
  onRegenerate: () => void;
  onChanged: (note: string) => void;
}) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [copied, setCopied] = useState(false);
  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string } & { data?: unknown }>) =>
    start(async () => {
      const r = await fn();
      onChanged(r.ok ? (r.message ?? "Done.") : (r.error ?? "Failed."));
    });
  const proposals: Proposal[] = m.parts.proposals ?? [];
  return (
    <div className="grid gap-2">
      {(m.parts.tools ?? []).map((t, i) => (
        <p key={i} className="text-xs text-muted-foreground">
          {t.ok ? "✓" : "✗"} {t.label}
        </p>
      ))}
      {m.content ? <Markdown>{m.content}</Markdown> : null}
      {m.parts.citations?.length ? (
        <ul className="grid gap-0.5 text-xs">
          {m.parts.citations.map((c) => (
            <li key={c.url}>
              <a href={c.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
                {c.title || c.url}
              </a>
            </li>
          ))}
        </ul>
      ) : null}
      {proposals.length ? (
        <ul className="grid gap-2">
          {proposals.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-2 rounded-lg border p-2 text-sm">
              <span className="min-w-0 flex-1">{p.summary}</span>
              {p.status === "pending" ? (
                <>
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      start(async () => {
                        const r = await decideProposalAction(m.id, p.id, true);
                        if (r.ok && r.data.href) router.push(r.data.href);
                        onChanged(r.ok ? (r.message ?? "Applied.") : r.error);
                      })
                    }
                  >
                    <Check aria-hidden="true" /> Apply
                  </Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => decideProposalAction(m.id, p.id, false))} aria-label={`Dismiss: ${p.summary}`}>
                    <X aria-hidden="true" />
                  </Button>
                </>
              ) : (
                <span className="text-xs text-muted-foreground">{p.status === "applied" ? "Applied" : "Dismissed"}</span>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
        <span className="mr-2">{costLabel(m)}</span>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="Copy answer"
          onClick={async () => {
            await navigator.clipboard.writeText(m.content);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        </Button>
        {isLast ? (
          <Button size="icon-sm" variant="ghost" aria-label="Regenerate answer" disabled={disabled} onClick={onRegenerate}>
            <RefreshCw aria-hidden="true" />
          </Button>
        ) : null}
        {allowNotes && m.content ? (
          <Button size="icon-sm" variant="ghost" aria-label="Use as note" title="Use as note" disabled={busy} onClick={() => run(() => saveAnswerAsNoteAction(m.id))}>
            <NotebookPen aria-hidden="true" />
          </Button>
        ) : null}
        <Button size="icon-sm" variant="ghost" aria-label="Good answer" aria-pressed={m.rating === 1} disabled={busy} onClick={() => run(() => rateMessageAction(m.id, m.rating === 1 ? 0 : 1))}>
          <ThumbsUp aria-hidden="true" className={m.rating === 1 ? "fill-current" : ""} />
        </Button>
        <Button size="icon-sm" variant="ghost" aria-label="Bad answer" aria-pressed={m.rating === -1} disabled={busy} onClick={() => run(() => rateMessageAction(m.id, m.rating === -1 ? 0 : -1))}>
          <ThumbsDown aria-hidden="true" className={m.rating === -1 ? "fill-current" : ""} />
        </Button>
      </div>
    </div>
  );
}
