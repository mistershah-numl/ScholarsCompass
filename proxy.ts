import { NextResponse, type NextRequest } from "next/server";
import { envIssues } from "@/lib/env";
import { buildCsp, generateNonce, storageOrigins } from "@/lib/security/csp";
import { VIEW_AS_COOKIE, isWrite, verifyViewAs } from "@/lib/security/view-as";
import { readSetupCompleted } from "@/lib/security/setup-state";

/**
 * Runs before every page request (Node.js runtime):
 *  1. Sets a fresh nonce-based CSP (BP §8.5).
 *  2. Until setup completes, sends every page to /setup (BP §2.1).
 *
 * Access mode, maintenance, roles and suspension are enforced server-side in
 * requireUser() on every request, not here, so they cannot be bypassed by
 * requests the proxy does not match.
 */

// Paths reachable while setup is incomplete.
const SETUP_ALLOWED = [/^\/setup(\/|$)/, /^\/login(\/|$)/, /^\/two-factor(\/|$)/];

// Once setup is complete it stays complete (until `pnpm admin:reset-setup`),
// so cache the positive answer briefly to avoid a DB read on every request.
let setupCompleteUntil = 0;
const SETUP_CACHE_MS = 30_000;

async function setupComplete(): Promise<boolean | null> {
  if (Date.now() < setupCompleteUntil) return true;
  try {
    if (await readSetupCompleted()) {
      setupCompleteUntil = Date.now() + SETUP_CACHE_MS;
      return true;
    }
    return false;
  } catch {
    // Database unreachable: let the page render its own error state.
    return null;
  }
}

/**
 * Read-only "view as" (BP §5.2): while an administrator views as a user, every
 * write (server actions and API calls) is refused here unless the signed cookie
 * says the owner approved write mode. Only the stop/refresh endpoints pass.
 */
async function blockedWhileViewing(request: NextRequest): Promise<boolean> {
  const cookie = request.cookies.get(VIEW_AS_COOKIE)?.value;
  if (!cookie || !isWrite(request.method)) return false;
  if (request.nextUrl.pathname.startsWith("/api/admin/impersonate/")) return false;
  const parsed = await verifyViewAs(cookie, process.env.AUTH_SECRET ?? "");
  return !parsed || parsed.mode !== "rw";
}

/** Shown instead of the site while required settings are missing or invalid (names only, never values). */
function misconfigured(issues: string[]): NextResponse {
  const lines = issues.map((i) => `  - ${i}`).join("\n");
  const body = `Scholar Compass is not configured yet.\n\nFix these environment variables in your hosting settings, then redeploy:\n${lines}\n`;
  return new NextResponse(body, { status: 503, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  const issues = envIssues();
  if (issues.length) {
    console.error(`[scholar-compass] Invalid environment configuration:\n${issues.join("\n")}`);
    return misconfigured(issues);
  }

  if (await blockedWhileViewing(request)) {
    return NextResponse.json({ error: "You are viewing as this user in read-only mode. Stop viewing to make changes." }, { status: 403 });
  }
  // API routes only needed the check above; they set their own headers.
  if (pathname.startsWith("/api/")) return NextResponse.next();

  if (!SETUP_ALLOWED.some((re) => re.test(pathname))) {
    const complete = await setupComplete();
    if (complete === false) {
      return NextResponse.redirect(new URL("/setup", request.url));
    }
  }

  const nonce = generateNonce();
  const csp = buildCsp(nonce, { dev: process.env.NODE_ENV === "development", fileOrigins: storageOrigins(process.env) });
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  requestHeaders.set("x-pathname", pathname);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    {
      source: "/((?!api/inngest|api/health|_next/static|_next/image|favicon.ico|robots.txt).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
