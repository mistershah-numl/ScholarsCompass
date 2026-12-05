import { Lock } from "lucide-react";
import Link from "next/link";
import { AuthCard } from "@/components/auth/auth-card";
import { accessDecision } from "@/lib/access/policy";
import { recordAudit } from "@/lib/audit";
import { getCurrentSession } from "@/lib/auth/current";
import { getAllowlist } from "@/lib/auth/guards";
import { invalidateSession } from "@/lib/auth/sessions";
import { getSettings } from "@/lib/settings";

export const metadata = { title: "Private instance" };

/**
 * Shown when access mode no longer admits the visitor. Their session is
 * revoked here (BP §3: "other users' sessions are revoked").
 */
export default async function PrivatePage() {
  const settings = await getSettings();
  const current = await getCurrentSession();
  let notAllowlisted = false;
  if (current) {
    const decision = accessDecision({
      mode: settings.accessMode,
      maintenance: false,
      role: current.user.role,
      status: current.user.status,
      email: current.user.email,
      allowlist: settings.accessMode === "allowlist" ? await getAllowlist() : [],
    });
    if (decision === "private" || decision === "not_allowlisted") {
      notAllowlisted = decision === "not_allowlisted";
      await invalidateSession(current.session.id);
      await recordAudit({
        actor: { id: current.user.id, email: current.user.email, role: "user" },
        action: "auth.session_revoked_by_access_mode",
        diff: { accessMode: settings.accessMode },
      });
    }
  }
  return (
    <AuthCard
      title={notAllowlisted ? "Access limited" : "This instance is private"}
      footer={
        <Link href="/login" className="underline underline-offset-4 hover:text-foreground">
          Sign in with another account
        </Link>
      }
    >
      <div className="flex gap-3 text-sm text-muted-foreground">
        <Lock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <p>
          {notAllowlisted
            ? `${settings.siteName} is currently limited to approved email addresses, and yours is no longer on the list.`
            : `${settings.siteName} is currently open only to its owner and administrators.`}{" "}
          You have been signed out.
          {settings.supportEmail ? ` Questions? Write to ${settings.supportEmail}.` : ""}
        </p>
      </div>
    </AuthCard>
  );
}
