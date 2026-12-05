import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireAdmin } from "@/lib/auth/guards";
import { getPublicOrigin } from "@/lib/request";
import { isStorageConfigured } from "@/lib/storage";
import Link from "next/link";
import { parseLegal } from "@/lib/legal";
import { EmailSettingsForm, LegalForm, SignInOptionsForm, SiteIdentityForm } from "./site-client";

export const metadata = { title: "Site settings · Admin" };

export default async function SiteSettingsPage() {
  const ctx = await requireAdmin({ next: "/dashboard/admin/site" });
  const s = ctx.settings;
  const email = s.email;
  return (
    <div className="grid gap-6">
      <h1 className="font-heading text-2xl font-semibold tracking-tight">Site settings</h1>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Identity</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <SiteIdentityForm
            defaults={{ siteName: s.siteName, supportEmail: s.supportEmail ?? "", defaultCurrency: s.defaultCurrency }}
            storageReady={isStorageConfigured()}
            hasLogo={Boolean(s.logoKey)}
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Email delivery</h2>
          </CardTitle>
          <CardDescription>Needed for password reset emails. Secrets are encrypted before they are stored.</CardDescription>
        </CardHeader>
        <CardContent>
          <EmailSettingsForm
            defaults={{
              provider: email.provider,
              from: email.provider === "none" ? "" : email.from,
              host: email.provider === "smtp" ? email.host : "",
              port: email.provider === "smtp" ? email.port : 587,
              secure: email.provider === "smtp" ? email.secure : false,
              user: email.provider === "smtp" ? (email.user ?? "") : "",
              hasSecret: email.provider === "resend" || (email.provider === "smtp" && Boolean(email.password)),
            }}
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Sign-in options</h2>
          </CardTitle>
          <CardDescription>Optional. Secrets are encrypted before they are stored and never shown again.</CardDescription>
        </CardHeader>
        <CardContent>
          <SignInOptionsForm
            defaults={{
              googleClientId: s.googleClientId ?? "",
              hasGoogleSecret: Boolean(s.googleClientSecret),
              turnstileSiteKey: s.turnstileSiteKey ?? "",
              hasTurnstileSecret: Boolean(s.turnstileSecret),
              callbackUrl: `${await getPublicOrigin()}/api/auth/google/callback`,
            }}
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Privacy and terms</h2>
          </CardTitle>
          <CardDescription>
            The <Link href="/privacy" className="underline underline-offset-4">privacy</Link> and{" "}
            <Link href="/terms" className="underline underline-offset-4">terms</Link> pages are generated from this site&apos;s settings (AI providers, prompt logging, key
            viewing) so they stay accurate. Add your details and any extra text here.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <LegalForm defaults={parseLegal(s.legal)} />
        </CardContent>
      </Card>
    </div>
  );
}
