import { Compass } from "lucide-react";
import Link from "next/link";
import type { AppSettings } from "@/lib/settings";

/** Site name and logo, both admin-configurable. */
export function SiteBrand({ settings, href = "/" }: { settings: AppSettings; href?: string }) {
  return (
    <Link href={href} className="flex items-center gap-2 font-heading text-base font-semibold tracking-tight">
      {settings.logoKey ? (
        // eslint-disable-next-line @next/next/no-img-element -- served by our own route; no remote optimisation needed
        <img src={`/api/site/logo?v=${settings.version}`} alt="" className="size-7 rounded-md object-contain" />
      ) : (
        <span className="flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
          <Compass className="size-4" aria-hidden="true" />
        </span>
      )}
      <span>{settings.siteName}</span>
    </Link>
  );
}
