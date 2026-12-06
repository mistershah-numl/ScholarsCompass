import Link from "next/link";
import { notFound } from "next/navigation";
import { OpportunityForm } from "@/components/opportunities/opportunity-form";
import { requireAdmin } from "@/lib/auth/guards";
import { getHistory, getOpportunity } from "@/lib/opportunities";
import { opportunityFormDefaults } from "@/lib/opportunities/form-defaults";
import { formatDateTime } from "@/lib/format";
import { adminUpdateAction } from "../actions";

export const metadata = { title: "Edit record · Admin" };

/** Full CRUD on one catalog record (BP §5.5), with its field history. */
export default async function AdminRecordPage({ params }: PageProps<"/dashboard/admin/catalog/[id]">) {
  const { id } = await params;
  const ctx = await requireAdmin({ next: `/dashboard/admin/catalog/${id}` });
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const found = await getOpportunity(ctx.user.id, id, { isAdmin: true });
  if (!found) notFound();
  const history = await getHistory(id);
  return (
    <div className="grid max-w-3xl gap-6">
      <div>
        <Link href="/dashboard/admin/catalog?tab=records" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
          ← Catalog
        </Link>
        <h1 className="mt-1 font-heading text-2xl font-semibold tracking-tight">{found.opp.title}</h1>
        <p className="text-sm text-muted-foreground">
          {found.opp.visibility} · created via {found.opp.createdVia} · {formatDateTime(found.opp.createdAt)} ·{" "}
          <Link href={`/dashboard/opportunities/${id}`} className="underline underline-offset-4">
            user view
          </Link>
        </p>
      </div>
      <OpportunityForm defaults={opportunityFormDefaults(found.opp, found.deadlines)} action={adminUpdateAction.bind(null, id)} submitLabel="Save record" />
      {found.opp.sources.length ? (
        <section className="grid gap-2">
          <h2 className="font-medium">Evidence ({found.opp.sources.length})</h2>
          <ul className="grid gap-1 text-sm">
            {found.opp.sources.map((s, i) => (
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
