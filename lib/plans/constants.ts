/** Plans and manual payments (SPEC §M). Dependency-free. */
export const PAYMENT_STATUSES = ["draft", "pending", "needs_info", "approved", "rejected", "reversed"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];
export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  draft: "Not submitted",
  pending: "Waiting for review",
  needs_info: "More information needed",
  approved: "Approved",
  rejected: "Rejected",
  reversed: "Reversed",
};

export const PROOF_MAX_BYTES = 10 * 1024 * 1024;

/** A payment reference like SC-7F3K-92: no 0/O or 1/I so it can be read aloud. */
export function paymentReference(random: () => number = Math.random): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const pick = (n: number) => Array.from({ length: n }, () => alphabet[Math.floor(random() * alphabet.length)]).join("");
  return `SC-${pick(4)}-${pick(2)}`;
}

export function formatMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

/** Amount mismatch (SPEC §M.4): different currency, or more than 1% (min 0.01) off. */
export function amountMismatch(expected: number, currency: string, paid: number | null, paidCurrency: string | null): boolean {
  if (paid === null) return true;
  if (paidCurrency && paidCurrency.toUpperCase() !== currency.toUpperCase()) return true;
  return Math.abs(paid - expected) > Math.max(0.01, expected * 0.01);
}
