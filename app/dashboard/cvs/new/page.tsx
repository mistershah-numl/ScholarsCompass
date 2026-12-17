import Link from "next/link";
import { ImportLatexForm, TemplatePicker } from "@/components/cvs/cv-client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/guards";
import { baseVersion } from "@/lib/cv";
import { isLatexWorkerConfigured } from "@/lib/latex/health";
import { LATEX_UPLOAD_MAX_BYTES } from "@/lib/cv/constants";
import { uploadCapBytes } from "@/lib/uploads/platform";

export const metadata = { title: "New CV" };

export default async function NewCvPage() {
  const ctx = await requireUser({ next: "/dashboard/cvs/new" });
  const hasBase = Boolean(await baseVersion(ctx.user.id));
  return (
    <div className="grid max-w-4xl gap-6">
      <div>
        <Link href="/dashboard/cvs" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
          ← CVs and drafts
        </Link>
        <h1 className="mt-1 font-heading text-2xl font-semibold tracking-tight">New CV</h1>
        <p className="text-sm text-muted-foreground">
          Your base CV is your master source; tailored versions derive from it. CVs are LaTeX, compiled to PDF.
          {isLatexWorkerConfigured() ? "" : " The LaTeX worker is not set up on this site, so CVs can be written but not compiled yet."}
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Start from a template</h2>
          </CardTitle>
          <CardDescription>Filled from your profile and projects. You can edit the LaTeX afterwards.</CardDescription>
        </CardHeader>
        <CardContent>
          <TemplatePicker hasBase={hasBase} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Upload your LaTeX</h2>
          </CardTitle>
          <CardDescription>A single .tex file, or a .zip with your .cls, .sty, .bib and images. It is compiled once to check it.</CardDescription>
        </CardHeader>
        <CardContent>
          <ImportLatexForm hasBase={hasBase} maxBytes={uploadCapBytes(LATEX_UPLOAD_MAX_BYTES)} />
        </CardContent>
      </Card>
    </div>
  );
}
