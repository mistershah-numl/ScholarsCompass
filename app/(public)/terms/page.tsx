import { Markdown } from "@/components/markdown";
import { termsMarkdown } from "@/lib/legal";
import { legalUpdated } from "@/lib/legal/facts";
import { getSettings } from "@/lib/settings";

export async function generateMetadata() {
  const settings = await getSettings();
  return { title: `Terms · ${settings.siteName}` };
}

export default async function TermsPage() {
  const settings = await getSettings();
  return (
    <article className="w-full max-w-3xl">
      <h1 className="mb-4 font-heading text-3xl font-semibold tracking-tight">Terms of use</h1>
      <Markdown>{termsMarkdown(settings, legalUpdated(settings))}</Markdown>
    </article>
  );
}
