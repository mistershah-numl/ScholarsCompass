import Link from "next/link";
import { DocumentUploader } from "@/components/documents/uploader";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { requireUser } from "@/lib/auth/guards";
import { customLabels, documentLimits, listDocuments, storageUsed } from "@/lib/documents";
import { DOC_CATEGORIES, DOC_CATEGORY_LABELS, DOC_STATUS_LABELS, formatBytes, type DocCategory } from "@/lib/documents/constants";
import { formatDate } from "@/lib/format";
import { isStorageConfigured } from "@/lib/storage";

export const metadata = { title: "Documents" };

const str = (v: unknown) => (typeof v === "string" ? v : "");

export default async function DocumentsPage({ searchParams }: PageProps<"/dashboard/documents">) {
  const ctx = await requireUser({ next: "/dashboard/documents" });
  const sp = await searchParams;
  const category = (DOC_CATEGORIES as readonly string[]).includes(str(sp.category)) ? (str(sp.category) as DocCategory) : undefined;
  const q = str(sp.q).slice(0, 100);
  const sort = str(sp.sort) === "name" ? "name" : "recent";
  const [docs, used, limits, labels] = await Promise.all([listDocuments(ctx.user.id, { category, q, sort }), storageUsed(ctx.user.id), documentLimits(ctx.user.id), customLabels(ctx.user.id)]);
  const pct = limits.quotaBytes ? Math.min(100, Math.round((used / limits.quotaBytes) * 100)) : 100;
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-semibold tracking-tight">Documents</h1>
          <p className="text-sm text-muted-foreground">Your CVs, transcripts, statements and other files. Text is extracted so chats and the Coach can read the documents you pick.</p>
        </div>
        <div className="grid gap-1 text-sm">
          <span>
            {formatBytes(used)} of {formatBytes(limits.quotaBytes)} used
          </span>
          <progress className="h-1.5 w-48" max={100} value={pct} aria-label="Storage used" />
        </div>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Upload</h2>
          </CardTitle>
          <CardDescription>The file type is checked from its content, not its name.</CardDescription>
        </CardHeader>
        <CardContent>
          <DocumentUploader labels={labels} maxFileBytes={limits.maxFileBytes} disabledReason={isStorageConfigured() ? null : "File storage is not set up on this site yet, so documents can't be uploaded. The administrator sets it up (S3_* settings)."} />
        </CardContent>
      </Card>
      <form className="flex flex-wrap items-end gap-2" role="search">
        <label className="grid gap-1 text-sm">
          Search
          <Input name="q" defaultValue={q} placeholder="File name or text" className="w-64" />
        </label>
        <label className="grid gap-1 text-sm">
          Category
          <NativeSelect name="category" defaultValue={category ?? ""}>
            <option value="">All</option>
            {DOC_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {DOC_CATEGORY_LABELS[c]}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="grid gap-1 text-sm">
          Sort
          <NativeSelect name="sort" defaultValue={sort}>
            <option value="recent">Newest first</option>
            <option value="name">Name</option>
          </NativeSelect>
        </label>
        <button type="submit" className={buttonVariants({ variant: "outline" })}>
          Apply
        </button>
      </form>
      {docs.length === 0 ? (
        <p className="text-sm text-muted-foreground">{q || category ? "No documents match." : "No documents yet. Upload your CV first: it can become your default CV for tailoring."}</p>
      ) : (
        <ul className="grid gap-2">
          {docs.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3">
              <div className="min-w-0">
                <Link href={`/dashboard/documents/${d.id}`} className="font-medium underline-offset-4 hover:underline">
                  {d.name}
                </Link>
                <p className="text-xs text-muted-foreground">
                  {d.category === "other" && d.customLabel ? d.customLabel : DOC_CATEGORY_LABELS[d.category]} · {formatBytes(d.sizeBytes)}
                  {d.pages ? ` · ${d.pages} page${d.pages === 1 ? "" : "s"}` : ""} · {formatDate(d.createdAt)}
                  {d.fileVersion > 1 ? ` · version ${d.fileVersion}` : ""}
                </p>
              </div>
              <div className="flex gap-1.5">
                {d.isDefaultCv ? <Badge>Default CV</Badge> : null}
                <Badge variant={d.status === "failed" ? "destructive" : d.status === "ready" ? "secondary" : "outline"}>{DOC_STATUS_LABELS[d.status]}</Badge>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
