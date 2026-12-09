import { describe, expect, it } from "vitest";
import { daysBetween, localParts, slotForHour } from "./time";

describe("time helpers", () => {
  it("reads the local date and hour in a time zone", () => {
    const t = new Date("2026-12-09T13:30:00Z");
    expect(localParts(t, "UTC")).toEqual({ date: "2026-12-09", hour: 13 });
    expect(localParts(t, "America/Toronto")).toEqual({ date: "2026-12-09", hour: 8 });
    expect(localParts(t, "Asia/Karachi")).toEqual({ date: "2026-12-09", hour: 18 });
    expect(localParts(new Date("2026-12-09T22:00:00Z"), "Asia/Tokyo").date).toBe("2026-12-10");
    // Unknown zones fall back to UTC instead of throwing.
    expect(localParts(t, "Mars/Olympus")).toEqual({ date: "2026-12-09", hour: 13 });
  });

  it("counts whole days between local dates", () => {
    expect(daysBetween("2026-12-09", "2026-12-23")).toBe(14);
    expect(daysBetween("2026-12-31", "2027-01-01")).toBe(1);
    expect(daysBetween("2026-03-28", "2026-03-30")).toBe(2);
    expect(daysBetween("2026-12-10", "2026-12-09")).toBe(-1);
  });

  it("maps hours to recommendation slots", () => {
    expect(slotForHour(7)).toBe("morning");
    expect(slotForHour(18)).toBe("evening");
    expect(slotForHour(8)).toBeNull();
  });
});
