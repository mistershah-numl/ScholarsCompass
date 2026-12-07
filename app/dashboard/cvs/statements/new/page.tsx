import Link from "next/link";
import { NewStatementForm } from "@/components/cvs/statement-client";
import { requireUser } from "@/lib/auth/guards";
import { targetOptions } from "@/lib/cv/targets";

export const metadata = { title: "New statement" };

export default async function NewStatementPage({ searchParams }: PageProps<"/dashboard/cvs/statements/new">) {
  const ctx = await requireUser({ next: "/dashboard/cvs/statements/new" });
  const sp = await searchParams;
  const targets = await targetOptions(ctx.user.id);
  const t = typeof sp.target === "string" && targets.some((x) => x.value === sp.target) ? sp.target : undefined;
  return (
    <div className="grid max-w-3xl gap-6">
      <div>
        <Link href="/dashboard/cvs?type=statement" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
          ← CVs and drafts
        </Link>
        <h1 className="mt-1 font-heading text-2xl font-semibold tracking-tight">New statement or cover letter</h1>
        <p className="text-sm text-muted-foreground">You approve an outline first; the text uses only facts from your profile, projects and CV. For feedback, use the Coach&apos;s Statement review.</p>
      </div>
      <NewStatementForm targets={targets} defaultTarget={t} />
    </div>
  );
}
