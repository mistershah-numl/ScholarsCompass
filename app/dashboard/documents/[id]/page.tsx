import Link from "next/link";
import { notFound } from "next/navigation";
import { DocumentActions, DocumentMetaForm, DocumentTextEditor } from "@/components/documents/document-detail";
import { LinkedPanel } from "@/components/links/linked-panel";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/guards";
import { customLabels, documentUsage, documentVersions, getDocument } from "@/lib/documents";
import { DOC_CATEGORY_LABELS, DOC_STATUS_LABELS, formatBytes } from "@/lib/documents/constants";
import { ocrCost } from "@/lib/documents/process";
import { formatDate, formatDateTime } from "@/lib/format";

export const metadata = { title: "Document" };

export default async function DocumentPage({ params }: PageProps<"/dashboard/documents/[id]">) {
  const { id } = await params;
  const ctx = await requireUser({ next: `/dashboard/documents/${id}` });
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const doc = await getDocument(ctx.user.id, id);
  if (!doc) notFound();
  const [versions, usage, labels, cost] = await Promise.all([documentVersions(ctx.user.id, id), documentUsage(ctx.user.id, doc), customLabels(ctx.user.id), ocrCost(doc)]);
  const fileUrl = `/api/documents/${doc.id}/file?v=${doc.fileVersion}`;
  const processing = ["queued", "extracting", "ocr"].includes(doc.status);
  return (
    <div className="grid gap-6">
      {processing ? <meta httpEquiv="refresh" content="5" /> : null}
      <div className="grid gap-2">
        <Link href="/dashboard/documents" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
          ← Documents
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={doc.status === "failed" ? "destructive" : doc.status === "ready" ? "secondary" : "outline"}>{DOC_STATUS_LABELS[doc.status]}</Badge>
          {doc.isDefaultCv ? <Badge>Default CV</Badge> : null}
        </div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight break-all">{doc.name}</h1>
        <p className="text-sm text-muted-foreground">
          {doc.category === "other" && doc.customLabel ? doc.customLabel : DOC_CATEGORY_LABELS[doc.category]} · {formatBytes(doc.sizeBytes)}
          {doc.pages ? ` · ${doc.pages} page${doc.pages === 1 ? "" : "s"}` : ""} · uploaded {formatDate(doc.createdAt)}
        </p>
        {doc.statusReason ? (
          <p role={doc.status === "failed" ? "alert" : "status"} className={doc.status === "failed" ? "text-sm text-destructive" : "text-sm"}>
            {doc.statusReason}
          </p>
        ) : null}
        <DocumentActions id={doc.id} name={doc.name} status={doc.status} isDefaultCv={doc.isDefaultCv} ocrCost={cost} usage={usage.drafts.length} />
      </div>
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="grid content-start gap-6">
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Preview</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {doc.kind === "image" ? (
                // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link, not an optimisable asset
                <img src={fileUrl} alt={doc.name} className="max-h-[70svh] rounded-md border object-contain" />
              ) : doc.kind === "pdf" ? (
                <iframe src={fileUrl} title={doc.name} className="h-[70svh] w-full rounded-md border" />
              ) : (
                <p className="text-sm text-muted-foreground">This file type is shown as its text below. Download it to see the original.</p>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Text</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {doc.skipExtraction && !doc.text ? (
                <p className="text-sm text-muted-foreground">You chose not to extract text from this document.</p>
              ) : processing ? (
                <p className="text-sm text-muted-foreground">{DOC_STATUS_LABELS[doc.status]}… This page refreshes until it is done.</p>
              ) : (
                <DocumentTextEditor id={doc.id} text={doc.text ?? ""} versions={versions.texts.map((t) => ({ version: t.version, source: t.source, createdAt: t.createdAt.toISOString(), chars: t.chars }))} />
              )}
            </CardContent>
          </Card>
        </div>
        <div className="grid content-start gap-6">
          <LinkedPanel userId={ctx.user.id} type="document" id={doc.id} />
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Details</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <DocumentMetaForm id={doc.id} labels={labels} defaults={{ name: doc.name, category: doc.category, customLabel: doc.customLabel ?? "", notes: doc.notes ?? "" }} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>File versions</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="grid gap-1 text-sm">
                {versions.files.map((f) => (
                  <li key={f.id} className="flex justify-between gap-2">
                    <span>
                      v{f.version} · {formatBytes(f.sizeBytes)} · {formatDateTime(f.createdAt)}
                    </span>
                    <a href={`/api/documents/${doc.id}/file?v=${f.version}&download=1`} className="underline underline-offset-4">
                      Download
                    </a>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Where it&apos;s used</h2>
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm">
              {usage.drafts.length ? (
                <ul className="grid gap-1">
                  {usage.drafts.map((d) => (
                    <li key={d.id}>
                      <Link href={`/dashboard/professors/${d.professorId}/email?draft=${d.id}`} className="underline underline-offset-4">
                        {d.subject || "(no subject)"}
                      </Link>{" "}
                      <span className="text-muted-foreground">{d.sentAt ? "sent" : "draft"}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground">Not attached to any email draft.</p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
