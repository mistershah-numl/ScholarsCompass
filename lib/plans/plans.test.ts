import { describe, expect, it } from "vitest";
import { amountMismatch, formatMoney, paymentReference } from "./constants";
import { planFormSchema, proofSchema } from "./schemas";

describe("plans", () => {
  it("makes readable, unambiguous references", () => {
    for (let i = 0; i < 200; i++) expect(paymentReference()).toMatch(/^SC-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{2}$/);
  });

  it("flags amount and currency mismatches (1% tolerance)", () => {
    expect(amountMismatch(100, "USD", 100, "usd")).toBe(false);
    expect(amountMismatch(100, "USD", 99.5, "USD")).toBe(false);
    expect(amountMismatch(100, "USD", 98, "USD")).toBe(true);
    expect(amountMismatch(100, "USD", 100, "PKR")).toBe(true);
    expect(amountMismatch(100, "USD", null, null)).toBe(true);
  });

  it("formats money and validates forms", () => {
    expect(formatMoney(19.99, "USD")).toBe("$19.99");
    expect(proofSchema.safeParse({ amountPaid: "20", currencyPaid: "usd", accountId: crypto.randomUUID(), transactionId: "TX123", paidOn: "2026-12-01" }).success).toBe(true);
    expect(proofSchema.safeParse({ amountPaid: "-1", currencyPaid: "USD", accountId: crypto.randomUUID(), transactionId: "TX123", paidOn: "2026-12-01" }).success).toBe(false);
    const plan = planFormSchema.parse({ name: "Pro", priceAmount: "9.99", currency: "usd", durationDays: "", creditsGeneral: "100" });
    expect(plan).toMatchObject({ currency: "USD", durationDays: undefined, creditsGeneral: 100, creditsCoach: 0, deepDiscovery: true });
  });
});
