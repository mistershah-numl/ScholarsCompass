import Link from "next/link";
import { Plus } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requireUser } from "@/lib/auth/guards";
import { listProjects } from "@/lib/projects";

export const metadata = { title: "Projects" };

export default async function ProjectsPage({ searchParams }: PageProps<"/dashboard/projects">) {
  const ctx = await requireUser({ next: "/dashboard/projects" });
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.slice(0, 100) : "";
  const rows = await listProjects(ctx.user.id, q);
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-semibold tracking-tight">Projects</h1>
          <p className="text-sm text-muted-foreground">Your research and technical work. Link projects to opportunities and professors to highlight them when tailoring a CV.</p>
        </div>
        <Link href="/dashboard/projects/new" className={buttonVariants()}>
          <Plus aria-hidden="true" /> New project
        </Link>
      </div>
      <form role="search" className="flex gap-2">
        <label htmlFor="pq" className="sr-only">
          Search projects
        </label>
        <Input id="pq" name="q" defaultValue={q} placeholder="Search title, summary or tags" className="max-w-sm" />
        <button type="submit" className={buttonVariants({ variant: "outline" })}>
          Search
        </button>
      </form>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{q ? "No project matches." : "No projects yet. Add the work you want on your CV: course projects, theses, research, internships."}</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {rows.map((p) => (
            <li key={p.id} className="grid gap-1 rounded-xl border p-4">
              <Link href={`/dashboard/projects/${p.id}`} className="font-medium underline-offset-4 hover:underline">
                {p.title}
              </Link>
              <p className="text-xs text-muted-foreground">{[p.role, p.organisation, [p.startDate, p.ongoing ? "present" : p.endDate].filter(Boolean).join(" – ")].filter(Boolean).join(" · ")}</p>
              {p.summary ? <p className="text-sm">{p.summary}</p> : null}
              {p.techTags.length || p.topicTags.length ? <p className="text-xs text-muted-foreground">{[...p.topicTags, ...p.techTags].slice(0, 8).join(" · ")}</p> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
