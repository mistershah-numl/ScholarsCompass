import Link from "next/link";
import { EMPTY_PROFESSOR_FORM, ProfessorForm } from "@/components/professors/professor-form";
import { requireUser } from "@/lib/auth/guards";
import { MailboxError, threadPrefill } from "@/lib/mailbox";
import { createProfessorAction } from "../actions";
import { createProfessorFromThreadAction } from "../mailbox/actions";

export const metadata = { title: "Add a professor" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function NewProfessorPage({ searchParams }: PageProps<"/dashboard/professors/new">) {
  const ctx = await requireUser({ next: "/dashboard/professors/new" });
  const { thread } = await searchParams;
  // From an imported email: prefill what the mail shows; the profile link is still required.
  const prefill =
    typeof thread === "string" && UUID.test(thread)
      ? await threadPrefill(ctx.user.id, thread).catch((e) => {
          if (e instanceof MailboxError) return null;
          throw e;
        })
      : null;
  const defaults = prefill
    ? { ...EMPTY_PROFESSOR_FORM, fullName: prefill.name, university: prefill.university, country: prefill.country, emails: [prefill.email], researchAreas: prefill.field ? [prefill.field] : [] }
    : EMPTY_PROFESSOR_FORM;
  return (
    <div className="grid max-w-3xl gap-6">
      <div>
        <Link href={prefill ? "/dashboard/professors/mailbox" : "/dashboard/professors?tab=to_contact"} className="text-sm text-muted-foreground underline-offset-4 hover:underline">
          ← {prefill ? "Mailbox" : "Professors"}
        </Link>
        <h1 className="mt-1 font-heading text-2xl font-semibold tracking-tight">Add a professor</h1>
        <p className="text-sm text-muted-foreground">
          Name, university and profile link are required. Professors you add are private to you and go to To contact; you can suggest them for the shared catalog later.
          {prefill ? " The imported emails are linked to this professor once you save." : ""}
        </p>
      </div>
      <ProfessorForm defaults={defaults} action={prefill ? createProfessorFromThreadAction.bind(null, thread as string) : createProfessorAction} submitLabel="Add professor" />
    </div>
  );
}
