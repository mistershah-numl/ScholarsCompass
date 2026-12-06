import { describe, expect, it } from "vitest";
import { countdownLabel, localToInstant, nextDeadline, openState } from "./dates";
import { dedupKey, normalizeText, urlKey } from "./normalize";

const NOW = new Date("2026-12-05T12:00:00Z");
const d = (iso: string) => new Date(iso);

describe("open-now rules (SPEC §F.3) at a fixed date", () => {
  it("past deadlines are closed, future ones open, near ones closing soon", () => {
    expect(openState({ opensAt: null, rolling: false, deadlines: [d("2026-11-30T23:59:59Z")] }, NOW)).toBe("closed");
    expect(openState({ opensAt: null, rolling: false, deadlines: [d("2027-02-01T23:59:59Z")] }, NOW)).toBe("open");
    expect(openState({ opensAt: null, rolling: false, deadlines: [d("2026-12-15T23:59:59Z")] }, NOW)).toBe("closing_soon");
    // exactly 14 days is still "closing soon"; 15 is open
    expect(openState({ opensAt: null, rolling: false, deadlines: [d("2026-12-19T12:00:00Z")] }, NOW)).toBe("closing_soon");
    expect(openState({ opensAt: null, rolling: false, deadlines: [d("2026-12-20T12:00:01Z")] }, NOW)).toBe("open");
  });

  it("one past and one future round: open, judged by the next round", () => {
    expect(openState({ opensAt: null, rolling: false, deadlines: [d("2026-10-01T00:00:00Z"), d("2027-03-01T00:00:00Z")] }, NOW)).toBe("open");
    expect(nextDeadline([d("2026-10-01T00:00:00Z"), d("2027-03-01T00:00:00Z")], NOW)?.toISOString()).toBe("2027-03-01T00:00:00.000Z");
  });

  it("future opening date is upcoming even with deadlines", () => {
    expect(openState({ opensAt: d("2027-01-10T00:00:00Z"), rolling: false, deadlines: [d("2027-03-01T00:00:00Z")] }, NOW)).toBe("upcoming");
  });

  it("rolling is open when no future deadline; no dates at all is unknown", () => {
    expect(openState({ opensAt: null, rolling: true, deadlines: [d("2026-01-01T00:00:00Z")] }, NOW)).toBe("open");
    expect(openState({ opensAt: null, rolling: false, deadlines: [] }, NOW)).toBe("unknown");
    expect(openState({ opensAt: d("2026-09-01T00:00:00Z"), rolling: false, deadlines: [] }, NOW)).toBe("unknown");
  });

  it("the closing-soon window is configurable", () => {
    expect(openState({ opensAt: null, rolling: false, deadlines: [d("2026-12-25T00:00:00Z")] }, NOW, 30)).toBe("closing_soon");
  });
});

describe("deadlines in the institution's time zone", () => {
  it("defaults to the end of the local day", () => {
    // 15 Jan 2027 23:59:59 in Montréal (UTC-5) is 16 Jan 04:59:59 UTC
    expect(localToInstant("2027-01-15", null, "America/Toronto")?.toISOString()).toBe("2027-01-16T04:59:59.000Z");
    expect(localToInstant("2027-01-15", null, null)?.toISOString()).toBe("2027-01-15T23:59:59.000Z");
  });

  it("handles a stated time and daylight saving time", () => {
    expect(localToInstant("2027-07-01", "17:00", "Europe/Paris")?.toISOString()).toBe("2027-07-01T15:00:00.000Z");
    expect(localToInstant("2027-01-01", "17:00", "Europe/Paris")?.toISOString()).toBe("2027-01-01T16:00:00.000Z");
  });

  it("rejects impossible dates and unknown zones fall back to UTC", () => {
    expect(localToInstant("2027-02-30", null, "UTC")).toBeNull();
    expect(localToInstant("15/01/2027", null, "UTC")).toBeNull();
    expect(localToInstant("2027-01-15", "12:00", "Mars/Olympus")?.toISOString()).toBe("2027-01-15T12:00:00.000Z");
  });

  it("countdowns", () => {
    expect(countdownLabel(d("2026-12-08T12:00:00Z"), NOW)).toBe("in 3 days");
    expect(countdownLabel(d("2026-12-05T15:00:00Z"), NOW)).toBe("in 3 hours");
    expect(countdownLabel(d("2026-12-03T11:00:00Z"), NOW)).toBe("2 days ago");
  });
});

describe("dedup keys (SPEC §F.5)", () => {
  it("ignore case, accents and punctuation", () => {
    expect(normalizeText("Bourse d'Excellence — UQAC (2027)!")).toBe("bourse d excellence uqac 2027");
    const a = dedupKey({ title: "MSc in Computer Science", institution: "Université Laval", type: "program", intakeYear: 2027 });
    const b = dedupKey({ title: "msc in computer science.", institution: "UNIVERSITE LAVAL", type: "program", intakeYear: 2027 });
    expect(a).toBe(b);
    expect(dedupKey({ title: "MSc in Computer Science", institution: "Université Laval", type: "scholarship", intakeYear: 2027 })).not.toBe(a);
  });

  it("URL keys ignore www, trailing slashes, query and fragment", () => {
    expect(urlKey("https://www.ulaval.ca/admission/?utm=x#top")).toBe(urlKey("http://ulaval.ca/admission"));
    expect(urlKey("https://uni.edu/a/index.html")).toBe("uni.edu/a");
  });
});
