import Link from "next/link";
import { EMPTY_PROFESSOR_FORM, ProfessorForm } from "@/components/professors/professor-form";
import { requireUser } from "@/lib/auth/guards";
import { createProfessorAction } from "../actions";

export const metadata = { title: "Add a professor" };

export default async function NewProfessorPage() {
  await requireUser({ next: "/dashboard/professors/new" });
  return (
    <div className="grid max-w-3xl gap-6">
      <div>
        <Link href="/dashboard/professors?tab=to_contact" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
          ← Professors
        </Link>
        <h1 className="mt-1 font-heading text-2xl font-semibold tracking-tight">Add a professor</h1>
        <p className="text-sm text-muted-foreground">
          Name, university and profile link are required. Professors you add are private to you and go to To contact; you can suggest them for the shared catalog later.
        </p>
      </div>
      <ProfessorForm defaults={EMPTY_PROFESSOR_FORM} action={createProfessorAction} submitLabel="Add professor" />
    </div>
  );
}
