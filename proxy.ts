import { NextResponse, type NextRequest } from "next/server";
import { buildCsp, generateNonce, storageOrigins } from "@/lib/security/csp";
import { readSettingsFresh } from "@/lib/settings";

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
    const settings = await readSettingsFresh();
    if (settings.setupCompletedAt) {
      setupCompleteUntil = Date.now() + SETUP_CACHE_MS;
      return true;
    }
    return false;
  } catch {
    // Database unreachable: let the page render its own error state.
    return null;
  }
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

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
      source: "/((?!api|_next/static|_next/image|favicon.ico|robots.txt).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
