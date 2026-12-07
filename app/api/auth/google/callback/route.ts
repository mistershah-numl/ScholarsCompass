import { decodeIdToken } from "arctic";
import { ensureDefaultPlan } from "@/lib/plans";
import { and, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { accessDecision, registrationDecision } from "@/lib/access/policy";
import { recordAudit } from "@/lib/audit";
import { setSessionCookie } from "@/lib/auth/cookies";
import { googleClient } from "@/lib/auth/google";
import { getAllowlist } from "@/lib/auth/guards";
import { safeEqual } from "@/lib/crypto/secretbox";
import { createSession } from "@/lib/auth/sessions";
import { findUserByEmail, isTotpEnabled, normalizeEmail } from "@/lib/auth/service";
import { db } from "@/lib/db";
import { oauthAccounts, users } from "@/lib/db/schema";
import { logger } from "@/lib/logger";
import { getPublicOrigin, getRequestMeta } from "@/lib/request";
import { getSettings, isSetupComplete } from "@/lib/settings";

type GoogleClaims = { sub: string; email?: string; email_verified?: boolean; name?: string };

export async function GET(request: Request) {
  const origin = await getPublicOrigin();
  const fail = (code: string) => Response.redirect(`${origin}/login?error=${code}`, 302);

  const url = new URL(request.url);
  const jar = await cookies();
  const storedState = jar.get("sc_google_state")?.value;
  const verifier = jar.get("sc_google_verifier")?.value;
  const next = jar.get("sc_google_next")?.value ?? "/dashboard";
  for (const name of ["sc_google_state", "sc_google_verifier", "sc_google_next"]) jar.delete(name);

  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !state || !storedState || !verifier || !safeEqual(state, storedState)) return fail("google");

  const settings = await getSettings();
  if (!isSetupComplete(settings)) return fail("google");

  let claims: GoogleClaims;
  try {
    const tokens = await googleClient(settings, origin).validateAuthorizationCode(code, verifier);
    // The ID token comes straight from Google's token endpoint over TLS (OIDC Core 3.1.3.7).
    claims = decodeIdToken(tokens.idToken()) as GoogleClaims;
  } catch (error) {
    logger.warn({ err: error }, "google token exchange failed");
    return fail("google");
  }
  if (!claims.sub || !claims.email) return fail("google");
  if (claims.email_verified !== true) return fail("google_unverified");

  const meta = await getRequestMeta();
  const email = normalizeEmail(claims.email);
  const allowlist = settings.accessMode === "allowlist" ? await getAllowlist() : [];

  // 1) Existing link, 2) existing account with the same verified email, 3) new account.
  const [linked] = await db
    .select({ userId: oauthAccounts.userId })
    .from(oauthAccounts)
    .where(and(eq(oauthAccounts.provider, "google"), eq(oauthAccounts.providerAccountId, claims.sub)));
  let userId = linked?.userId ?? null;
  let created = false;

  if (!userId) {
    const existing = await findUserByEmail(email);
    if (existing) {
      userId = existing.id;
    } else {
      const decision = registrationDecision({
        mode: settings.accessMode,
        setupComplete: true,
        email,
        allowlist,
        invite: { valid: false, reason: "missing" },
      });
      if (!decision.ok) return fail("google_closed");
      const [user] = await db
        .insert(users)
        .values({ email, name: (claims.name ?? email.split("@")[0]).slice(0, 120), emailVerifiedAt: new Date() })
        .onConflictDoNothing({ target: users.email })
        .returning({ id: users.id });
      if (!user) return fail("google");
      userId = user.id;
      created = true;
      await ensureDefaultPlan(user.id).catch(() => undefined);
    }
    await db.insert(oauthAccounts).values({ provider: "google", providerAccountId: claims.sub, userId }).onConflictDoNothing();
  }

  const account = (await findUserByEmail(email)) ?? null;
  if (!account || account.id !== userId) return fail("google");
  const decision = accessDecision({
    mode: settings.accessMode,
    maintenance: settings.maintenanceMode,
    role: account.role,
    status: account.status,
    email: account.email,
    allowlist,
  });
  if (decision === "private" || decision === "maintenance" || decision === "not_allowlisted") return fail("google_access");

  const { token, expiresAt } = await createSession(userId, { ...meta, mfaVerified: false });
  await setSessionCookie(token, expiresAt);
  await recordAudit({
    actor: { id: userId, email: account.email, role: account.role ?? "user" },
    action: created ? "auth.signup" : "auth.login",
    diff: { method: "google" },
    ...meta,
  });
  const mfa = await isTotpEnabled(userId);
  return Response.redirect(`${origin}${mfa ? `/login/two-factor?next=${encodeURIComponent(next)}` : next}`, 302);
}
