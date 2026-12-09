import "server-only";
import { asc, eq } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { accessDecision } from "@/lib/access/policy";
import { getCurrentSession } from "@/lib/auth/current";
import { hasFreshMfa, isMfaPending, type ValidatedSession } from "@/lib/auth/sessions";
import { db } from "@/lib/db";
import { allowlistEntries, userRoles, users } from "@/lib/db/schema";
import { activeImpersonation } from "@/lib/admin/impersonation";
import { VIEW_AS_COOKIE } from "@/lib/security/view-as";
import { getSettings, isSetupComplete, type AppSettings } from "@/lib/settings";

/**
 * Central authorisation (BP §8.1). Every page, Server Action and route handler
 * resolves the user through one of these. Nothing from the browser (IDs, roles,
 * plans) is trusted.
 */
export type AuthContext = {
  session: ValidatedSession["session"];
  user: ValidatedSession["user"];
  settings: AppSettings;
  isAdmin: boolean;
  isOwner: boolean;
  /** Set while an administrator is viewing as this user (BP §5.2). */
  impersonator?: { id: string; email: string; role: string; impersonationId: string; writeMode: boolean; writeRequested: boolean };
};

export class ReadOnlyImpersonationError extends Error {
  constructor() {
    super("You are viewing as this user in read-only mode.");
    this.name = "ReadOnlyImpersonationError";
  }
}

/** Swap in the user an administrator is viewing as. Writes are refused unless the owner approved write mode. */
async function applyImpersonation(ctx: AuthContext): Promise<AuthContext> {
  if (!ctx.isAdmin) return ctx;
  const jar = await cookies();
  if (!jar.get(VIEW_AS_COOKIE)) return ctx;
  const active = await activeImpersonation(ctx.user.id);
  if (!active) return ctx;
  const [target] = await db
    .select({ id: users.id, email: users.email, name: users.name, status: users.status, statusReason: users.statusReason, role: userRoles.role })
    .from(users)
    .leftJoin(userRoles, eq(userRoles.userId, users.id))
    .where(eq(users.id, active.targetId))
    .limit(1);
  // Nobody views as the owner, except the owner; an admin can't view as another admin unless they are the owner.
  if (!target || (target.role !== null && !ctx.isOwner)) return ctx;
  const writeMode = active.cookieMode === "rw";
  if (!writeMode && (await headers()).get("next-action")) throw new ReadOnlyImpersonationError();
  return {
    ...ctx,
    user: { ...target, role: target.role ?? null, totpEnabled: false },
    isAdmin: false,
    isOwner: false,
    impersonator: { id: ctx.user.id, email: ctx.user.email, role: ctx.user.role ?? "admin", impersonationId: active.id, writeMode, writeRequested: active.writeRequested },
  };
}

export const getAllowlist = cache(async (): Promise<string[]> => {
  const rows = await db.select({ pattern: allowlistEntries.pattern }).from(allowlistEntries).orderBy(asc(allowlistEntries.pattern));
  return rows.map((r) => r.pattern);
});

function loginUrl(next?: string) {
  return next && next.startsWith("/") && !next.startsWith("//") ? `/login?next=${encodeURIComponent(next)}` : "/login";
}

/**
 * Resolve the signed-in user, enforcing: setup complete, session valid, second
 * factor passed, admin 2FA enrolled, account status, maintenance and access mode.
 */
export async function requireUser(options: { next?: string } = {}): Promise<AuthContext> {
  const settings = await getSettings();
  if (!isSetupComplete(settings)) redirect("/setup");
  const current = await getCurrentSession();
  if (!current) redirect(loginUrl(options.next));
  if (isMfaPending(current)) redirect("/login/two-factor");
  const isAdmin = current.user.role !== null;
  // 2FA is mandatory for owner/admin: force enrolment before anything else.
  if (isAdmin && !current.user.totpEnabled) redirect("/two-factor/setup");

  const decision = accessDecision({
    mode: settings.accessMode,
    maintenance: settings.maintenanceMode,
    role: current.user.role,
    status: current.user.status,
    email: current.user.email,
    allowlist: settings.accessMode === "allowlist" ? await getAllowlist() : [],
  });
  if (decision === "banned" || decision === "suspended") redirect("/suspended");
  if (decision === "maintenance") redirect("/maintenance");
  if (decision === "private") redirect("/private");
  if (decision === "not_allowlisted") redirect("/private?reason=allowlist");

  return applyImpersonation({ session: current.session, user: current.user, settings, isAdmin, isOwner: current.user.role === "owner" });
}

/** Admin area: non-admins get a 404 so the area is not discoverable (BP §8.3). */
export async function requireAdmin(options: { next?: string } = {}): Promise<AuthContext> {
  const current = await getCurrentSession();
  if (!current || current.user.role === null) notFound();
  const ctx = await requireUser(options);
  // While viewing as a user, the admin area is closed: stop viewing first.
  if (ctx.impersonator) redirect("/dashboard?viewing=1");
  if (!ctx.isAdmin) notFound();
  return ctx;
}

export async function requireOwner(options: { next?: string } = {}): Promise<AuthContext> {
  const ctx = await requireAdmin(options);
  if (!ctx.isOwner) notFound();
  return ctx;
}

export class FreshMfaRequiredError extends Error {
  constructor() {
    super("Confirm your two-factor code to continue.");
    this.name = "FreshMfaRequiredError";
  }
}

/** Sensitive actions require the second factor within the last 10 minutes (BP §8.4). */
export function hasRecentMfa(ctx: AuthContext): boolean {
  return hasFreshMfa(ctx.session);
}

export function assertFreshMfa(ctx: AuthContext): void {
  if (!hasFreshMfa(ctx.session)) throw new FreshMfaRequiredError();
}

/** The audit actor. While viewing as a user, actions are recorded under the administrator (BP §5.2). */
export function auditActor(ctx: Pick<AuthContext, "user"> & { impersonator?: AuthContext["impersonator"] }) {
  if (ctx.impersonator) return { id: ctx.impersonator.id, email: ctx.impersonator.email, role: `${ctx.impersonator.role} (as ${ctx.user.email})` };
  return { id: ctx.user.id, email: ctx.user.email, role: ctx.user.role ?? "user" };
}
