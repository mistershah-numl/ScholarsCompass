/**
 * The "view as" cookie (BP §5.2): `<impersonationId>.<ro|rw>.<hmac>`, signed with
 * AUTH_SECRET so neither the id nor the mode can be changed in the browser. Pure
 * Web Crypto, so the proxy can check it before any write reaches the app.
 */
export const VIEW_AS_COOKIE = "sc_view_as";
export const VIEW_AS_MAX_MINUTES = 60;

const enc = new TextEncoder();

async function key(secret: string) {
  return crypto.subtle.importKey("raw", enc.encode(`view-as:${secret}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

function b64url(bytes: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export async function signViewAs(id: string, mode: "ro" | "rw", secret: string): Promise<string> {
  const sig = await crypto.subtle.sign("HMAC", await key(secret), enc.encode(`${id}.${mode}`));
  return `${id}.${mode}.${b64url(sig)}`;
}

export async function verifyViewAs(value: string | undefined, secret: string): Promise<{ id: string; mode: "ro" | "rw" } | null> {
  if (!value || !secret) return null;
  const m = value.match(/^([0-9a-f-]{36})\.(ro|rw)\.([A-Za-z0-9_-]+)$/);
  if (!m) return null;
  const expected = await signViewAs(m[1], m[2] as "ro" | "rw", secret);
  // Constant-time comparison of equal-length strings.
  if (expected.length !== value.length) return null;
  let diff = 0;
  for (let i = 0; i < value.length; i++) diff |= expected.charCodeAt(i) ^ value.charCodeAt(i);
  return diff === 0 ? { id: m[1], mode: m[2] as "ro" | "rw" } : null;
}

/** Requests that may change data. */
export function isWrite(method: string): boolean {
  return !["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase());
}
