/**
 * node-postgres currently treats sslmode=require as verify-full, but pg v9 will
 * switch to libpq semantics where `require` skips certificate verification.
 * Pin the strict behaviour explicitly so an upgrade can never weaken TLS.
 */
export function withStrictSsl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.searchParams.get("sslmode") === "require") {
      parsed.searchParams.set("sslmode", "verify-full");
      return parsed.toString();
    }
  } catch {
    // Not a parseable URL: leave it for the driver to report.
  }
  return url;
}
