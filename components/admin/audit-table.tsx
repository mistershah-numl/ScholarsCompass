import Link from "next/link";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { summarizeDiff, type AuditRow } from "@/lib/audit/query";
import { formatDateTime } from "@/lib/format";

/** Audit events (server component). */
export function AuditTable({ rows, emptyText }: { rows: AuditRow[]; emptyText: string }) {
  if (!rows.length) return <p className="rounded-lg border p-6 text-center text-sm text-muted-foreground">{emptyText}</p>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>When</TableHead>
          <TableHead>Who</TableHead>
          <TableHead>Action</TableHead>
          <TableHead>Target</TableHead>
          <TableHead>Details</TableHead>
          <TableHead>IP</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.id} className="align-top">
            <TableCell className="whitespace-nowrap">{formatDateTime(r.createdAt)}</TableCell>
            <TableCell>
              {r.actorId ? (
                <Link href={`/dashboard/admin/users/${r.actorId}`} className="underline-offset-4 hover:underline">
                  {r.actorEmail ?? r.actorId}
                </Link>
              ) : (
                <span className="text-muted-foreground">{r.actorEmail ?? "System"}</span>
              )}
              {r.actorRole && r.actorRole !== "user" ? <span className="block text-xs capitalize text-muted-foreground">{r.actorRole}</span> : null}
            </TableCell>
            <TableCell className="font-mono text-xs">{r.action}</TableCell>
            <TableCell className="text-xs">
              {r.targetType === "user" && r.targetId ? (
                <Link href={`/dashboard/admin/users/${r.targetId}`} className="underline-offset-4 hover:underline">
                  {r.targetEmail ?? r.targetId}
                </Link>
              ) : r.targetType ? (
                <span>
                  {r.targetType}
                  {r.targetId ? <span className="block break-all text-muted-foreground">{r.targetId}</span> : null}
                </span>
              ) : null}
            </TableCell>
            <TableCell className="max-w-md text-xs break-words text-muted-foreground">{summarizeDiff(r.diff)}</TableCell>
            <TableCell className="text-xs text-muted-foreground">{r.ip ?? ""}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
