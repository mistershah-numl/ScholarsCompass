import Link from "next/link";
import { notFound } from "next/navigation";
import { DraftEditor, DraftRequestForm } from "@/components/professors/email-composer";
import { requireUser } from "@/lib/auth/guards";
import { listApplications } from "@/lib/opportunities";
import { getProfessor } from "@/lib/professors";
import { DRAFT_PURPOSES, DRAFT_PURPOSE_LABELS, type DraftPurpose } from "@/lib/professors/constants";
import { getDraft } from "@/lib/professors/drafts";

export const metadata = { title: "Write an email" };

export default async function EmailPage({ params, searchParams }: PageProps<"/dashboard/professors/[id]/email">) {
  const { id } = await params;
  const sp = await searchParams;
  const ctx = await requireUser({ next: `/dashboard/professors/${id}/email` });
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const found = await getProfessor(ctx.user.id, id);
  if (!found) notFound();
  const draftId = typeof sp.draft === "string" && /^[0-9a-f-]{36}$/i.test(sp.draft) ? sp.draft : null;
  const draft = draftId ? await getDraft(ctx.user.id, draftId) : null;
  if (draftId && (!draft || draft.professorId !== id)) notFound();
  const verified = found.emails.filter((e) => e.state === "verified").map((e) => e.email);
  const contacted = found.events.some((e) => e.kind === "sent");
  const apps = draft ? [] : await listApplications(ctx.user.id);

  return (
    <div className="grid max-w-5xl gap-6">
      <div>
        <Link href={`/dashboard/professors/${id}?view=outreach`} className="text-sm text-muted-foreground underline-offset-4 hover:underline">
          ← {found.prof.fullName}
        </Link>
        <h1 className="mt-1 font-heading text-2xl font-semibold tracking-tight">
          {draft ? `${DRAFT_PURPOSE_LABELS[draft.purpose as DraftPurpose]} to ${found.prof.fullName}` : `Write to ${found.prof.fullName}`}
        </h1>
        <p className="text-sm text-muted-foreground">The app never sends email. Edit the draft, send it from your own email, then use Mark sent to record it and set a follow-up.</p>
      </div>
      {draft ? (
        <DraftEditor
          professorId={id}
          emails={verified}
          draft={{
            id: draft.id,
            to: draft.toEmail ?? "",
            subject: draft.subject,
            body: draft.body,
            attachments: draft.attachments,
            citations: draft.citations,
            sentAt: draft.sentAt?.toISOString() ?? null,
            language: draft.language,
          }}
        />
      ) : verified.length ? (
        <DraftRequestForm
          professorId={id}
          emails={verified}
          opportunities={apps.map((a) => ({ id: a.saved.opportunityId, title: a.title }))}
          defaultPurpose={typeof sp.purpose === "string" && (DRAFT_PURPOSES as readonly string[]).includes(sp.purpose) ? (sp.purpose as DraftPurpose) : contacted ? "follow_up" : "first_contact"}
        />
      ) : (
        <p className="rounded-lg border p-6 text-center text-sm text-muted-foreground">
          Drafting needs an email verified on an official page. Add one on the professor&apos;s overview with the page that shows it.
        </p>
      )}
    </div>
  );
}
