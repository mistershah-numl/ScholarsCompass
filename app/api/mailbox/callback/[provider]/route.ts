import { cookies } from "next/headers";
import { featureAllowed } from "@/lib/access/features";
import { recordAudit } from "@/lib/audit";
import { auditActor, requireUser } from "@/lib/auth/guards";
import { safeEqual } from "@/lib/crypto/secretbox";
import { enqueueMailboxSync } from "@/lib/jobs/dispatch";
import { logger } from "@/lib/logger";
import { saveConnection } from "@/lib/mailbox";
import { MAIL_PROVIDERS, type MailProvider } from "@/lib/mailbox/constants";
import { SCOPES, oauthClient, sealTokens } from "@/lib/mailbox/oauth";
import { fetchAccountEmail } from "@/lib/mailbox/providers";
import { requestSync } from "@/lib/mailbox/sync";
import { getPublicOrigin, getRequestMeta } from "@/lib/request";

export async function GET(request: Request, ctx: RouteContext<"/api/mailbox/callback/[provider]">) {
  const auth = await requireUser({ next: "/dashboard/settings/mailboxes" });
  const { provider } = await ctx.params;
  const origin = await getPublicOrigin();
  const back = (q: string) => Response.redirect(`${origin}/dashboard/settings/mailboxes?${q}`, 302);
  if (!MAIL_PROVIDERS.includes(provider as MailProvider)) return new Response("Not found", { status: 404 });
  const p = provider as MailProvider;

  const url = new URL(request.url);
  const jar = await cookies();
  const stored = jar.get("sc_mail_state")?.value ?? "";
  const verifier = jar.get("sc_mail_verifier")?.value;
  const ack = jar.get("sc_mail_ack")?.value;
  for (const name of ["sc_mail_state", "sc_mail_verifier", "sc_mail_ack"]) jar.delete({ name, path: "/api/mailbox" });

  if (url.searchParams.get("error")) return back("error=denied");
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !state || !verifier || !ack || !safeEqual(`${p}:${state}`, stored)) return back("error=state");
  if (!featureAllowed(auth.settings.featureFlags, "mailbox_import", auth.isAdmin)) return back("error=disabled");
  // The disclosure the user saw must match the current admin-visibility setting.
  if ((ack === "admin") !== auth.settings.adminMailVisibility) return back("error=disclosure_changed");

  try {
    const tokens = await oauthClient(auth.settings, p, origin).validateAuthorizationCode(code, verifier);
    const granted = (() => {
      try {
        return tokens.scopes();
      } catch {
        return SCOPES[p];
      }
    })();
    const needed = p === "gmail" ? "https://www.googleapis.com/auth/gmail.readonly" : "Mail.Read";
    if (!granted.some((s) => s.toLowerCase().endsWith(needed.toLowerCase()))) return back("error=scope");
    const accountEmail = await fetchAccountEmail(p, tokens.accessToken());
    const { id, created } = await saveConnection(auth.user.id, {
      provider: p,
      accountEmail,
      tokens: sealTokens(auth.user.id, tokens),
      scopes: granted,
      adminVisible: auth.settings.adminMailVisibility,
    });
    const meta = await getRequestMeta();
    await recordAudit({ actor: auditActor(auth), action: created ? "mailbox.connect" : "mailbox.reconnect", targetType: "mailbox_connection", targetId: id, diff: { provider: p }, ...meta });
    if (await requestSync(auth.user.id, id)) await enqueueMailboxSync(id);
    return back(`connected=${id}`);
  } catch (error) {
    logger.warn({ err: error, provider: p }, "mailbox oauth exchange failed");
    return back("error=exchange");
  }
}
