import Link from "next/link";
import { notFound } from "next/navigation";
import { ProfessorForm } from "@/components/professors/professor-form";
import { requireUser } from "@/lib/auth/guards";
import { getProfessor } from "@/lib/professors";
import { professorFormDefaults } from "@/lib/professors/form-defaults";
import { updateProfessorAction } from "../../actions";

export const metadata = { title: "Edit professor" };

export default async function EditProfessorPage({ params }: PageProps<"/dashboard/professors/[id]/edit">) {
  const { id } = await params;
  const ctx = await requireUser({ next: `/dashboard/professors/${id}/edit` });
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const found = await getProfessor(ctx.user.id, id);
  // Only private entries the user added can be edited directly; catalog entries take suggestions.
  if (!found || found.prof.visibility !== "private" || found.prof.createdBy !== ctx.user.id) notFound();
  return (
    <div className="grid max-w-3xl gap-6">
      <div>
        <Link href={`/dashboard/professors/${id}`} className="text-sm text-muted-foreground underline-offset-4 hover:underline">
          ← Back
        </Link>
        <h1 className="mt-1 font-heading text-2xl font-semibold tracking-tight">Edit: {found.prof.fullName}</h1>
      </div>
      <ProfessorForm defaults={professorFormDefaults(found.prof, found.emails)} action={updateProfessorAction.bind(null, id)} submitLabel="Save changes" />
    </div>
  );
}
