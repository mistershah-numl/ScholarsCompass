/**
 * Strict Content-Security-Policy with a per-request nonce (BP §8.5).
 *
 * Scripts: only nonce'd scripts (and what they load, via 'strict-dynamic').
 * Styles: 'unsafe-inline' is kept for style *attributes* (component libraries
 * position popovers with inline styles, and nonces cannot cover attributes).
 * Script injection is the threat CSP primarily guards against here.
 */
export function buildCsp(nonce: string, { dev = false, fileOrigins = [] }: { dev?: boolean; fileOrigins?: string[] } = {}): string {
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...(dev ? ["'unsafe-eval'"] : [])],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:", ...fileOrigins],
    "font-src": ["'self'"],
    "connect-src": ["'self'", ...(dev ? ["ws:", "wss:"] : []), "https://challenges.cloudflare.com"],
    "frame-src": ["'self'", "https://challenges.cloudflare.com", ...fileOrigins],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
    ...(dev ? {} : { "upgrade-insecure-requests": [] }),
  };
  return Object.entries(directives)
    .map(([key, values]) => (values.length ? `${key} ${values.join(" ")}` : key))
    .join("; ");
}

export function generateNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}

/**
 * Origins that serve signed links to the user's own files (SPEC §J.3), so PDFs and
 * images can be shown inline. Derived from the S3_* bootstrap settings.
 */
export function storageOrigins(env: Record<string, string | undefined>): string[] {
  const bucket = env.S3_BUCKET;
  if (!bucket) return [];
  try {
    if (env.S3_ENDPOINT) {
      const u = new URL(env.S3_ENDPOINT);
      const pathStyle = env.S3_FORCE_PATH_STYLE === "true" || env.S3_FORCE_PATH_STYLE === "1";
      return [pathStyle ? u.origin : `${u.protocol}//${bucket}.${u.host}`];
    }
    return [`https://${bucket}.s3.${env.S3_REGION || "us-east-1"}.amazonaws.com`];
  } catch {
    return [];
  }
}
