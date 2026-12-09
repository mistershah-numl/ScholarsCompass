import Link from "next/link";
import { notFound } from "next/navigation";
import { getLog } from "@/lib/admin/ai-logs";
import { recordAudit } from "@/lib/audit";
import { auditActor, requireAdmin } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/format";
import { getRequestMeta } from "@/lib/request";

export const metadata = { title: "AI request · Admin" };

/** One AI request: metadata always; the conversation only if bodies were stored. Viewing a body is audited. */
export default async function AiLogPage({ params }: PageProps<"/dashboard/admin/ai/logs/[requestId]">) {
  const { requestId } = await params;
  const ctx = await requireAdmin({ next: `/dashboard/admin/ai/logs/${requestId}` });
  if (!/^[0-9a-f-]{36}$/i.test(requestId)) notFound();
  const r = await getLog(requestId);
  if (!r) notFound();
  if (r.log) await recordAudit({ actor: auditActor(ctx), action: "admin.ai_log_view", targetType: "ai_request", targetId: requestId, ...(await getRequestMeta()) });
  const u = r.usage;
  const json = (v: unknown) => JSON.stringify(v, null, 2).slice(0, 60_000);
  return (
    <div className="grid gap-4">
      <Link href="/dashboard/admin/ai/logs" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
        ← AI logs
      </Link>
      <dl className="grid grid-cols-[9rem_1fr] gap-1.5 text-sm">
        <dt className="text-muted-foreground">When</dt>
        <dd>{formatDateTime(u.createdAt)}</dd>
        <dt className="text-muted-foreground">User</dt>
        <dd>{r.email ?? "system"}</dd>
        <dt className="text-muted-foreground">Feature</dt>
        <dd>{u.feature}</dd>
        <dt className="text-muted-foreground">Model</dt>
        <dd>
          {u.provider} · {u.model} · {u.keySource} key
        </dd>
        <dt className="text-muted-foreground">Tokens</dt>
        <dd>
          {u.tokensIn} in / {u.tokensOut} out · {u.estCostUsd !== null ? `$${Number(u.estCostUsd).toFixed(4)}` : "cost unknown"} · {u.latencyMs ?? "?"} ms
        </dd>
        <dt className="text-muted-foreground">Status</dt>
        <dd className={u.status === "error" ? "text-destructive" : ""}>{u.status === "error" ? `${u.errorCode ?? "error"}: ${u.errorMessage ?? ""}` : "ok"}</dd>
      </dl>
      {r.log ? (
        <div className="grid gap-3">
          <details open>
            <summary className="cursor-pointer font-medium">Prompt</summary>
            <pre className="mt-2 max-h-[50svh] overflow-auto rounded-md bg-muted p-3 text-xs whitespace-pre-wrap">{json(r.log.prompt)}</pre>
          </details>
          <details open>
            <summary className="cursor-pointer font-medium">Response</summary>
            <pre className="mt-2 max-h-[50svh] overflow-auto rounded-md bg-muted p-3 text-xs whitespace-pre-wrap">{json(r.log.response)}</pre>
          </details>
          {r.log.toolCalls ? (
            <details>
              <summary className="cursor-pointer font-medium">Tool calls</summary>
              <pre className="mt-2 max-h-[40svh] overflow-auto rounded-md bg-muted p-3 text-xs whitespace-pre-wrap">{json(r.log.toolCalls)}</pre>
            </details>
          ) : null}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">The conversation was not stored (logging was off, or it was purged after the retention period).</p>
      )}
    </div>
  );
}
