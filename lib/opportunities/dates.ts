import { CLOSING_SOON_DAYS_DEFAULT, type OpenState } from "./constants";

/**
 * Date rules for opportunities (SPEC §F.3). Pure functions: the server passes
 * `now`, so tests can pin it.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

function isValidZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Offset (ms) of `tz` from UTC at the given instant. */
function zoneOffset(instant: Date, tz: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/**
 * The instant at which a local wall-clock time occurs in `tz`.
 * Deadlines without a time default to the end of that day (23:59:59) in the institution's zone (UTC if unknown).
 */
export function localToInstant(dateStr: string, timeStr: string | null | undefined, tz: string | null | undefined): Date | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!d) return null;
  const t = timeStr ? /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(timeStr) : null;
  if (timeStr && !t) return null;
  const [y, mo, da] = [Number(d[1]), Number(d[2]), Number(d[3])];
  const [h, mi, s] = t ? [Number(t[1]), Number(t[2]), Number(t[3] ?? 0)] : [23, 59, 59];
  if (mo < 1 || mo > 12 || da < 1 || da > 31 || h > 23 || mi > 59 || s > 59) return null;
  const wall = Date.UTC(y, mo - 1, da, h, mi, s);
  const check = new Date(wall);
  if (check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== da) return null;
  const zone = tz && isValidZone(tz) ? tz : "UTC";
  // Two passes handle DST transitions.
  let guess = wall - zoneOffset(new Date(wall), zone);
  guess = wall - zoneOffset(new Date(guess), zone);
  return new Date(guess);
}

export type DateFacts = {
  opensAt: Date | null;
  rolling: boolean;
  deadlines: Date[];
};

/** SPEC §F.3 open-now rules. */
export function openState(facts: DateFacts, now: Date, closingSoonDays = CLOSING_SOON_DAYS_DEFAULT): OpenState {
  const { opensAt, rolling, deadlines } = facts;
  if (!opensAt && !rolling && deadlines.length === 0) return "unknown";
  if (opensAt && opensAt.getTime() > now.getTime()) return "upcoming";
  const future = deadlines.filter((d) => d.getTime() >= now.getTime()).sort((a, b) => a.getTime() - b.getTime());
  if (future.length) {
    return future[0].getTime() - now.getTime() <= closingSoonDays * DAY_MS ? "closing_soon" : "open";
  }
  if (rolling) return "open";
  if (deadlines.length) return "closed";
  // Opened in the past, no deadline, not rolling: we can't say it's still open.
  return "unknown";
}

export function nextDeadline(deadlines: Date[], now: Date): Date | null {
  const future = deadlines.filter((d) => d.getTime() >= now.getTime()).sort((a, b) => a.getTime() - b.getTime());
  return future[0] ?? null;
}

/** Whole days from `now` until `when` (negative when past). */
export function daysUntil(when: Date, now: Date): number {
  return Math.ceil((when.getTime() - now.getTime()) / DAY_MS);
}

export function countdownLabel(when: Date, now: Date): string {
  const ms = when.getTime() - now.getTime();
  if (ms < 0) {
    const days = Math.floor(-ms / DAY_MS);
    return days === 0 ? "passed today" : `${days} day${days === 1 ? "" : "s"} ago`;
  }
  const hours = Math.floor(ms / (60 * 60 * 1000));
  if (hours < 24) return hours <= 1 ? "in under an hour" : `in ${hours} hours`;
  const days = Math.ceil(ms / DAY_MS);
  return `in ${days} day${days === 1 ? "" : "s"}`;
}
