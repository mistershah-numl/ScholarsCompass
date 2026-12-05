import { generateCodeVerifier, generateState } from "arctic";
import { cookies } from "next/headers";
import { safeNext } from "@/lib/auth/schemas";
import { googleClient, isGoogleSignInEnabled } from "@/lib/auth/google";
import { getPublicOrigin } from "@/lib/request";
import { getSettings, isSetupComplete } from "@/lib/settings";

const COOKIE_OPTS = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 600 } as const;

export async function GET(request: Request) {
  const settings = await getSettings();
  if (!isSetupComplete(settings) || !isGoogleSignInEnabled(settings)) {
    return new Response("Not found", { status: 404 });
  }
  const state = generateState();
  const verifier = generateCodeVerifier();
  const origin = await getPublicOrigin();
  const url = googleClient(settings, origin).createAuthorizationURL(state, verifier, ["openid", "email", "profile"]);
  url.searchParams.set("prompt", "select_account");

  const jar = await cookies();
  jar.set("sc_google_state", state, COOKIE_OPTS);
  jar.set("sc_google_verifier", verifier, COOKIE_OPTS);
  jar.set("sc_google_next", safeNext(new URL(request.url).searchParams.get("next")), COOKIE_OPTS);
  return Response.redirect(url, 302);
}
