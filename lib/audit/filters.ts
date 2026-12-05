import type { AuditFilter } from "./query";

const one = (v: string | string[] | null | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Parse audit filters from search params (page or CSV route). Invalid values are dropped. */
export function parseAuditFilter(get: (name: string) => string | string[] | null | undefined) {
  const user = one(get("user"));
  const action = one(get("action")).trim().slice(0, 60);
  const q = one(get("q")).trim().slice(0, 100);
  const from = one(get("from"));
  const to = one(get("to"));
  const filter: AuditFilter = {
    userId: UUID.test(user) ? user : undefined,
    action: action || undefined,
    q: q || undefined,
    from: DAY.test(from) ? new Date(`${from}T00:00:00Z`) : undefined,
    // "to" is inclusive of that whole day.
    to: DAY.test(to) ? new Date(new Date(`${to}T00:00:00Z`).getTime() + 86_400_000) : undefined,
  };
  return { filter, raw: { user: filter.userId ?? "", action, q, from: DAY.test(from) ? from : "", to: DAY.test(to) ? to : "" } };
}

/** CSV cell: quoted, and neutralised against spreadsheet formula injection. */
export function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? "" : typeof value === "string" ? value : value instanceof Date ? value.toISOString() : JSON.stringify(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}
