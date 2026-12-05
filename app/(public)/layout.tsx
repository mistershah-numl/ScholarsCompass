import Link from "next/link";
import { SiteBrand } from "@/components/site-brand";
import { getSettings } from "@/lib/settings";

export default async function PublicLayout({ children }: LayoutProps<"/">) {
  const settings = await getSettings();
  return (
    <div className="flex min-h-svh flex-col">
      <header className="px-6 py-5">
        <SiteBrand settings={settings} />
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pt-6 pb-16 sm:pt-12">{children}</main>
      <footer className="flex justify-center gap-4 px-6 py-6 text-xs text-muted-foreground">
        <Link href="/privacy" className="hover:text-foreground">
          Privacy
        </Link>
        <Link href="/terms" className="hover:text-foreground">
          Terms
        </Link>
      </footer>
    </div>
  );
}
