import Link from "next/link";
import { OpportunityForm } from "@/components/opportunities/opportunity-form";
import { requireUser } from "@/lib/auth/guards";
import { opportunityFormDefaults } from "@/lib/opportunities/form-defaults";
import { createOpportunityAction, fetchDetailsAction } from "../actions";

export const metadata = { title: "Add an opportunity" };

export default async function NewOpportunityPage() {
  await requireUser({ next: "/dashboard/opportunities/new" });
  return (
    <div className="grid max-w-3xl gap-6">
      <div>
        <Link href="/dashboard/opportunities?tab=saved" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
          ← Opportunities
        </Link>
        <h1 className="mt-1 font-heading text-2xl font-semibold tracking-tight">Add an opportunity</h1>
        <p className="text-sm text-muted-foreground">
          Only the title, type and official link are required. Items you add are private to you; you can suggest them for the shared catalog later.
        </p>
      </div>
      <OpportunityForm defaults={opportunityFormDefaults(null)} action={createOpportunityAction} fetchDetails={fetchDetailsAction} submitLabel="Add and save" />
    </div>
  );
}
