/** Time-zone helpers for scheduled work (pure). */

/** The local date (YYYY-MM-DD) and hour in a time zone; falls back to UTC for unknown zones. */
export function localParts(instant: Date, timeZone: string | null | undefined): { date: string; hour: number } {
  const tz = timeZone || "UTC";
  try {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(instant);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
    return { date: `${get("year")}-${get("month")}-${get("day")}`, hour: Number(get("hour")) };
  } catch {
    return localParts(instant, "UTC");
  }
}

/** Whole days from `from` (a local date) to `to` (a local date), both YYYY-MM-DD. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Which auto-recommendation slot (if any) this local hour is (SPEC §N.4: morning and evening). */
export function slotForHour(hour: number): "morning" | "evening" | null {
  return hour === 7 ? "morning" : hour === 18 ? "evening" : null;
}
