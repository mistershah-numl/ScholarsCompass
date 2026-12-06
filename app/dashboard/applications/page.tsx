import Link from "next/link";
import { flag } from "@/components/opportunities/bits";
import { ApplicationsList } from "@/components/opportunities/applications-list";
import { Kanban, type BoardCard } from "@/components/opportunities/kanban";
import { buttonVariants } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/guards";
import { listApplications } from "@/lib/opportunities";
import { cn } from "@/lib/utils";

export const metadata = { title: "Applications" };

export default async function ApplicationsPage({ searchParams }: PageProps<"/dashboard/applications">) {
  const ctx = await requireUser({ next: "/dashboard/applications" });
  const sp = await searchParams;
  const archived = sp.archived === "1";
  const view = archived || sp.view === "list" ? "list" : "board";
  const now = new Date();
  const rows = await listApplications(ctx.user.id, { archived });
  const cards: BoardCard[] = rows.map((r) => ({
    id: r.saved.id,
    opportunityId: r.saved.opportunityId,
    title: r.title,
    institution: r.institution ?? r.provider,
    country: r.country,
    flag: flag(r.country),
    status: r.saved.status,
    priority: r.saved.priority,
    nextDeadline: r.nextDeadline?.toISOString() ?? null,
    checklistDone: r.saved.checklist.filter((c) => c.done).length,
    checklistTotal: r.saved.checklist.length,
  }));
  // Re-mount the board whenever the server data changes so local drag state never goes stale.
  const signature = cards.map((c) => `${c.id}:${c.status}`).join(",");
  const tab = (key: string, label: string, href: string, current: boolean) => (
    <Link key={key} href={href} aria-current={current ? "page" : undefined} className={cn("-mb-px border-b-2 px-3 py-2 text-sm", current ? "border-primary font-medium" : "border-transparent text-muted-foreground hover:text-foreground")}>
      {label}
    </Link>
  );

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-semibold tracking-tight">Applications</h1>
          <p className="text-sm text-muted-foreground">Drag cards between columns, or use the list for bulk changes. Only you can see this board.</p>
        </div>
        <Link href="/dashboard/opportunities" className={buttonVariants({ variant: "outline" })}>
          Find opportunities
        </Link>
      </div>
      <nav aria-label="Application views" className="flex gap-1 border-b">
        {tab("board", "Board", "/dashboard/applications", view === "board")}
        {tab("list", "List", "/dashboard/applications?view=list", view === "list" && !archived)}
        {tab("archived", "Archived", "/dashboard/applications?archived=1", archived)}
      </nav>
      {cards.length === 0 ? (
        <p className="rounded-lg border p-6 text-center text-sm text-muted-foreground">
          {archived ? "Nothing is archived." : "No applications yet. Save an opportunity from Discover or the Catalog, or add one by hand, and it appears here."}
        </p>
      ) : view === "board" ? (
        <Kanban key={signature} cards={cards} nowIso={now.toISOString()} />
      ) : (
        <ApplicationsList key={signature} cards={cards} nowIso={now.toISOString()} archived={archived} />
      )}
    </div>
  );
}
