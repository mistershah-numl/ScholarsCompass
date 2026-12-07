import { describe, expect, it } from "vitest";
import { CREDIT_ACTIONS, formatCredits, poolForAction, roundCredits } from "./constants";
import { adjustCreditsSchema, costsFormSchema } from "./schemas";
import { parseCreditSettings } from "./settings";

describe("credits", () => {
  it("puts only Coach messages in the coach pool", () => {
    expect(CREDIT_ACTIONS.filter((a) => poolForAction(a) === "coach")).toEqual(["coach_message"]);
  });

  it("rounds to 2 decimals and formats", () => {
    expect(roundCredits(0.1 + 0.2)).toBe(0.3);
    expect(formatCredits(2)).toBe("2");
    expect(formatCredits(2.5)).toBe("2.50");
  });

  it("seeds nothing: an empty setting means every action is free", () => {
    const s = parseCreditSettings({});
    expect(s.costs).toEqual({});
    expect(s.expireUnusedAtPlanEnd).toBe(false);
    expect(parseCreditSettings({ costs: { coach_message: 0.5 } }).costs.coach_message).toBe(0.5);
    // A bad stored value falls back to defaults instead of crashing.
    expect(parseCreditSettings({ costs: { coach_message: -1 } }).costs).toEqual({});
  });

  it("validates the admin forms", () => {
    const blank = Object.fromEntries(CREDIT_ACTIONS.map((a) => [a, ""]));
    expect(costsFormSchema.safeParse({ ...blank, coach_message: "1.25" }).success).toBe(true);
    expect(costsFormSchema.safeParse({ ...blank, coach_message: "1.255" }).success).toBe(false);
    expect(costsFormSchema.safeParse({ ...blank, coach_message: "-1" }).success).toBe(false);
    expect(adjustCreditsSchema.safeParse({ pool: "general", amount: "-2.5", note: "refund" }).success).toBe(true);
    expect(adjustCreditsSchema.safeParse({ pool: "general", amount: "0", note: "nothing" }).success).toBe(false);
    expect(adjustCreditsSchema.safeParse({ pool: "general", amount: "5", note: "" }).success).toBe(false);
  });
});
