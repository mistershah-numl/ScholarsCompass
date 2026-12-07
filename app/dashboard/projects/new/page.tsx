import Link from "next/link";
import { ProjectEditor } from "@/components/projects/project-editor";
import { requireUser } from "@/lib/auth/guards";
import { EMPTY_PROJECT } from "@/lib/projects/schemas";

export const metadata = { title: "New project" };

export default async function NewProjectPage() {
  await requireUser({ next: "/dashboard/projects/new" });
  return (
    <div className="grid max-w-3xl gap-6">
      <div>
        <Link href="/dashboard/projects" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
          ← Projects
        </Link>
        <h1 className="mt-1 font-heading text-2xl font-semibold tracking-tight">New project</h1>
        <p className="text-sm text-muted-foreground">Projects are always private. After saving, AI help can turn your notes into CV bullets.</p>
      </div>
      <ProjectEditor id={null} defaults={EMPTY_PROJECT} aiAllowed={false} />
    </div>
  );
}
