import Link from "next/link";
import { notFound } from "next/navigation";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { recordAudit } from "@/lib/audit";
import { auditActor, requireAdmin } from "@/lib/auth/guards";
import { formatDate } from "@/lib/format";
import { adminCanViewMail, getConnection, listThreads } from "@/lib/mailbox";
import { FOLLOW_UP_LEVEL_LABELS, MAIL_OUTCOME_LABELS } from "@/lib/mailbox/constants";
import { getRequestMeta } from "@/lib/request";

export const metadata = { title: "Imported mail · Admin" };

const UUID = /^[0-9a-f-]{36}$/i;

/** Admin view of one user's imported mail: only when the owner allows it and the user connected under that disclosure. Audited. */
export default async function AdminUserMailPage({ params, searchParams }: PageProps<"/dashboard/admin/users/[id]/mail">) {
  const { id } = await params;
  const { connection } = await searchParams;
  const ctx = await requireAdmin({ next: `/dashboard/admin/users/${id}` });
  if (!UUID.test(id) || typeof connection !== "string" || !UUID.test(connection)) notFound();
  const conn = await getConnection(id, connection);
  if (!conn || !adminCanViewMail(ctx.settings.adminMailVisibility, conn)) notFound();
  const rows = await listThreads(id, { connectionId: conn.id });
  await recordAudit({ actor: auditActor(ctx), action: "admin.mailbox_view", targetType: "mailbox_connection", targetId: conn.id, diff: { userId: id, threads: rows.length }, ...(await getRequestMeta()) });
  return (
    <div className="grid gap-6">
      <div>
        <Link href={`/dashboard/admin/users/${id}`} className="text-sm text-muted-foreground underline-offset-4 hover:underline">
          ← User
        </Link>
        <h1 className="mt-1 font-heading text-2xl font-semibold tracking-tight">Imported mail: {conn.label}</h1>
        <p className="text-sm text-muted-foreground">This view is recorded in the audit log.</p>
      </div>
      {rows.length ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Recipient</TableHead>
              <TableHead>Subject</TableHead>
              <TableHead>First sent</TableHead>
              <TableHead>Response</TableHead>
              <TableHead>Follow-up</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(({ thread: t, professorName }) => (
              <TableRow key={t.id}>
                <TableCell>
                  {professorName ?? t.recipientName ?? ""} <span className="text-muted-foreground">{t.recipientEmail}</span>
                </TableCell>
                <TableCell className="max-w-80 truncate">{t.subject}</TableCell>
                <TableCell>{formatDate(t.firstSentAt)}</TableCell>
                <TableCell>{MAIL_OUTCOME_LABELS[t.outcome]}</TableCell>
                <TableCell>{FOLLOW_UP_LEVEL_LABELS[t.recommendation]}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <p className="text-sm text-muted-foreground">Nothing imported from this mailbox.</p>
      )}
    </div>
  );
}
