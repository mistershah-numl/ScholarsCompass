import Link from "next/link";
import { notFound } from "next/navigation";
import { ProfessorForm } from "@/components/professors/professor-form";
import { requireAdmin } from "@/lib/auth/guards";
import { formatDateTime } from "@/lib/format";
import { getProfessor, getProfessorHistory } from "@/lib/professors";
import { EMAIL_STATE_LABELS } from "@/lib/professors/constants";
import { professorFormDefaults } from "@/lib/professors/form-defaults";
import { adminUpdateProfAction } from "../../prof-actions";

export const metadata = { title: "Edit professor · Admin" };

/** Full CRUD on one professor record, with emails, evidence and field history. */
export default async function AdminProfessorPage({ params }: PageProps<"/dashboard/admin/catalog/professors/[id]">) {
  const { id } = await params;
  const ctx = await requireAdmin({ next: `/dashboard/admin/catalog/professors/${id}` });
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const found = await getProfessor(ctx.user.id, id, { isAdmin: true });
  if (!found) notFound();
  const history = await getProfessorHistory(id);
  const { prof, emails } = found;
  return (
    <div className="grid max-w-3xl gap-6">
      <div>
        <Link href="/dashboard/admin/catalog?entity=professors&tab=records" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
          ← Catalog
        </Link>
        <h1 className="mt-1 font-heading text-2xl font-semibold tracking-tight">{prof.fullName}</h1>
        <p className="text-sm text-muted-foreground">
          {prof.visibility} · created via {prof.createdVia} · {formatDateTime(prof.createdAt)} ·{" "}
          <Link href={`/dashboard/professors/${id}`} className="underline underline-offset-4">
            user view
          </Link>
        </p>
      </div>
      <section className="grid gap-2">
        <h2 className="font-medium">Emails ({emails.length})</h2>
        {emails.length ? (
          <ul className="grid gap-1 text-sm">
            {emails.map((e) => (
              <li key={e.id}>
                <span className="font-medium">{e.email}</span> · {EMAIL_STATE_LABELS[e.state]}
                {e.sourceUrl ? (
                  <>
                    {" · "}
                    <a href={e.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-4">
                      source
                    </a>
                  </>
                ) : null}
                {e.addedBy ? " · added by a user for themselves" : ""}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No emails stored.</p>
        )}
      </section>
      <ProfessorForm
        defaults={professorFormDefaults(prof, emails)}
        action={adminUpdateProfAction.bind(null, id)}
        submitLabel="Save record"
        redirectTo={(pid) => `/dashboard/admin/catalog/professors/${pid}`}
      />
      {prof.sources.length ? (
        <section className="grid gap-2">
          <h2 className="font-medium">Evidence ({prof.sources.length})</h2>
          <ul className="grid gap-1 text-sm">
            {prof.sources.map((s, i) => (
              <li key={i} className="border-l-2 pl-3">
                <span className="text-xs text-muted-foreground">{s.field}: </span>
                <q className="italic">{s.quote}</q>{" "}
                <a href={s.url} target="_blank" rel="noopener noreferrer nofollow" className="text-xs underline underline-offset-4">
                  source
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {history.length ? (
        <section className="grid gap-2">
          <h2 className="font-medium">History</h2>
          <ul className="grid gap-1 text-sm">
            {history.map((h) => (
              <li key={h.id}>
                {formatDateTime(h.createdAt)} · {h.field}: {JSON.stringify(h.oldValue)} → {JSON.stringify(h.newValue)} {h.source ? `(${h.source})` : ""}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
