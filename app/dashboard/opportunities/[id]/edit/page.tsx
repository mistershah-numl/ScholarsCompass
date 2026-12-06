import Link from "next/link";
import { notFound } from "next/navigation";
import { OpportunityForm } from "@/components/opportunities/opportunity-form";
import { requireUser } from "@/lib/auth/guards";
import { getOpportunity } from "@/lib/opportunities";
import { opportunityFormDefaults } from "@/lib/opportunities/form-defaults";
import { updateOpportunityAction } from "../../actions";

export const metadata = { title: "Edit opportunity" };

export default async function EditOpportunityPage({ params }: PageProps<"/dashboard/opportunities/[id]/edit">) {
  const { id } = await params;
  const ctx = await requireUser({ next: `/dashboard/opportunities/${id}/edit` });
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const found = await getOpportunity(ctx.user.id, id);
  // Only private items the user added can be edited directly; catalog items take suggestions.
  if (!found || found.opp.visibility !== "private" || found.opp.createdBy !== ctx.user.id) notFound();
  return (
    <div className="grid max-w-3xl gap-6">
      <div>
        <Link href={`/dashboard/opportunities/${id}`} className="text-sm text-muted-foreground underline-offset-4 hover:underline">
          ← Back
        </Link>
        <h1 className="mt-1 font-heading text-2xl font-semibold tracking-tight">Edit: {found.opp.title}</h1>
      </div>
      <OpportunityForm defaults={opportunityFormDefaults(found.opp, found.deadlines)} action={updateOpportunityAction.bind(null, id)} submitLabel="Save changes" />
    </div>
  );
}
