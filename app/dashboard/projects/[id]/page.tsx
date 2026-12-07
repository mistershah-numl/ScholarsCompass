import Link from "next/link";
import { notFound } from "next/navigation";
import { CopyContextButton } from "@/components/chat/copy-context";
import { EntityChat } from "@/components/chat/entity-chat";
import { LinkedPanel } from "@/components/links/linked-panel";
import { ProjectEditor } from "@/components/projects/project-editor";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { featureAllowed } from "@/lib/access/features";
import { requireUser } from "@/lib/auth/guards";
import { getProject } from "@/lib/projects";

export const metadata = { title: "Project" };

export default async function ProjectPage({ params }: PageProps<"/dashboard/projects/[id]">) {
  const { id } = await params;
  const ctx = await requireUser({ next: `/dashboard/projects/${id}` });
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const p = await getProject(ctx.user.id, id);
  if (!p) notFound();
  const chatAllowed = featureAllowed(ctx.settings.featureFlags, "contextual_chat", ctx.isAdmin);
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/dashboard/projects" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
            ← Projects
          </Link>
          <h1 className="mt-1 font-heading text-2xl font-semibold tracking-tight">{p.title}</h1>
        </div>
        <CopyContextButton scope="project" entityId={p.id} />
      </div>
      <ProjectEditor
        id={p.id}
        aiAllowed={featureAllowed(ctx.settings.featureFlags, "cv_tailoring", ctx.isAdmin)}
        defaults={{
          title: p.title,
          role: p.role ?? "",
          organisation: p.organisation ?? "",
          startDate: p.startDate ?? "",
          endDate: p.endDate ?? "",
          ongoing: p.ongoing,
          summary: p.summary ?? "",
          details: p.details ?? "",
          techTags: p.techTags,
          topicTags: p.topicTags,
          metrics: p.metrics,
          links: p.links,
          publications: p.publications,
          teamSize: p.teamSize ?? undefined,
          bullets: p.bullets,
        }}
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <LinkedPanel userId={ctx.user.id} type="project" id={p.id} />
        {chatAllowed ? (
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Ask about this project</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <EntityChat userId={ctx.user.id} scope="project" entityId={p.id} />
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
