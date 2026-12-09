import { ImportWizard } from "@/components/import/import-wizard";
import { requireUser } from "@/lib/auth/guards";

export const metadata = { title: "Import" };

export default async function ImportPage() {
  await requireUser({ next: "/dashboard/import" });
  return (
    <div className="grid max-w-5xl gap-6">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Import from a spreadsheet</h1>
        <p className="text-sm text-muted-foreground">
          Moving from a spreadsheet? Save it as CSV with a header row. Rows that match something already on the site or in your list are linked instead of duplicated. Imported items are
          private and marked unverified until you re-check them. Up to 500 rows at a time.
        </p>
      </div>
      <ImportWizard />
    </div>
  );
}
