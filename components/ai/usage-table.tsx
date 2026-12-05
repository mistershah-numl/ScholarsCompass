import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AI_FEATURE_LABELS, PROVIDER_INFO, type AiFeature, type KeyProvider } from "@/lib/ai/constants";
import type { UsageRow } from "@/lib/ai/usage";
import { formatDateTime } from "@/lib/format";

const featureLabel = (f: string) => (f === "search" ? "Web search" : (AI_FEATURE_LABELS[f as AiFeature] ?? f));
const providerLabel = (p: string) => PROVIDER_INFO[p as KeyProvider]?.label ?? p;

/** AI usage rows (server component). Metadata only; never prompts. */
export function UsageTable({ rows, showUser = false, emptyText }: { rows: UsageRow[]; showUser?: boolean; emptyText: string }) {
  if (!rows.length) return <p className="rounded-lg border p-6 text-center text-sm text-muted-foreground">{emptyText}</p>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>When</TableHead>
          {showUser ? <TableHead>User</TableHead> : null}
          <TableHead>Feature</TableHead>
          <TableHead>Model</TableHead>
          <TableHead>Key</TableHead>
          <TableHead className="text-right">Tokens in / out</TableHead>
          <TableHead className="text-right">Est. cost</TableHead>
          <TableHead>Status</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.id} className="align-top">
            <TableCell className="whitespace-nowrap">{formatDateTime(r.createdAt)}</TableCell>
            {showUser ? <TableCell>{r.userEmail ?? (r.userId ? "Deleted user" : "System")}</TableCell> : null}
            <TableCell>{featureLabel(r.feature)}</TableCell>
            <TableCell>
              <span className="block">{r.model}</span>
              <span className="block text-xs text-muted-foreground">{providerLabel(r.provider)}</span>
            </TableCell>
            <TableCell>{r.keySource === "user" ? "Own key" : "Platform"}</TableCell>
            <TableCell className="text-right tabular-nums">
              {r.tokensIn.toLocaleString()} / {r.tokensOut.toLocaleString()}
            </TableCell>
            <TableCell className="text-right tabular-nums">{r.estCostUsd === null ? "—" : `$${r.estCostUsd.toFixed(4)}`}</TableCell>
            <TableCell>
              {r.status === "ok" ? (
                <Badge variant="secondary">OK</Badge>
              ) : (
                <span className="grid gap-1">
                  <Badge variant="destructive">Failed</Badge>
                  {r.errorMessage ? <span className="text-xs text-muted-foreground">{r.errorMessage}</span> : null}
                </span>
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
