import { generateCodeVerifier, generateState } from "arctic";
import { cookies } from "next/headers";
import { featureAllowed } from "@/lib/access/features";
import { requireUser } from "@/lib/auth/guards";
import { MAIL_PROVIDERS, type MailProvider } from "@/lib/mailbox/constants";
import { SCOPES, oauthClient, providerConfigured } from "@/lib/mailbox/oauth";
import { getPublicOrigin } from "@/lib/request";

const COOKIE_OPTS = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/api/mailbox", maxAge: 600 } as const;

/** Start the read-only mailbox OAuth flow (BP §6A.3). Requires the disclosure to be accepted (?ack=1). */
export async function GET(request: Request, ctx: RouteContext<"/api/mailbox/connect/[provider]">) {
  const auth = await requireUser({ next: "/dashboard/settings/mailboxes" });
  const { provider } = await ctx.params;
  const origin = await getPublicOrigin();
  const back = (code: string) => Response.redirect(`${origin}/dashboard/settings/mailboxes?error=${code}`, 302);
  if (!MAIL_PROVIDERS.includes(provider as MailProvider)) return new Response("Not found", { status: 404 });
  const p = provider as MailProvider;
  if (!featureAllowed(auth.settings.featureFlags, "mailbox_import", auth.isAdmin)) return back("disabled");
  if (!providerConfigured(auth.settings, p)) return back("not_configured");
  if (new URL(request.url).searchParams.get("ack") !== "1") return back("disclosure");

  const state = generateState();
  const verifier = generateCodeVerifier();
  const url = oauthClient(auth.settings, p, origin).createAuthorizationURL(state, verifier, SCOPES[p]);
  if (p === "gmail") {
    url.searchParams.set("access_type", "offline");
    url.searchParams.set("prompt", "consent");
    url.searchParams.set("include_granted_scopes", "false");
  } else url.searchParams.set("prompt", "select_account");
  const jar = await cookies();
  jar.set("sc_mail_state", `${p}:${state}`, COOKIE_OPTS);
  jar.set("sc_mail_verifier", verifier, COOKIE_OPTS);
  jar.set("sc_mail_ack", auth.settings.adminMailVisibility ? "admin" : "private", COOKIE_OPTS);
  return Response.redirect(url, 302);
}
