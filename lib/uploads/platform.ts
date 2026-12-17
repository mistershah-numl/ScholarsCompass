/**
 * Vercel rejects request bodies over 4.5 MB before the app sees them, with an opaque error.
 * On Vercel every upload limit is capped below that, so users get a clear message instead.
 */
export const SERVERLESS_UPLOAD_CAP_BYTES = 4 * 1024 * 1024;

export function uploadCapBytes(limit: number): number {
  return process.env.VERCEL ? Math.min(limit, SERVERLESS_UPLOAD_CAP_BYTES) : limit;
}

export function formatMb(bytes: number): string {
  const mb = bytes / 1024 / 1024;
  return `${Number.isInteger(mb) ? mb : mb.toFixed(1)} MB`;
}
