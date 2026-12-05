import { Markdown } from "@/components/markdown";
import { legalFacts, legalUpdated } from "@/lib/legal/facts";
import { privacyMarkdown } from "@/lib/legal";
import { getSettings } from "@/lib/settings";

export async function generateMetadata() {
  const settings = await getSettings();
  return { title: `Privacy · ${settings.siteName}` };
}

export default async function PrivacyPage() {
  const settings = await getSettings();
  const md = privacyMarkdown(settings, await legalFacts(settings), legalUpdated(settings));
  return (
    <article className="w-full max-w-3xl">
      <h1 className="mb-4 font-heading text-3xl font-semibold tracking-tight">Privacy policy</h1>
      <Markdown>{md}</Markdown>
    </article>
  );
}
