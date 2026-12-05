/** Estimated USD cost from token counts and a per-1M-token price. Null when no price is known. */
export function estimateCostUsd(
  tokensIn: number,
  tokensOut: number,
  price: { inputPerMtok: number; outputPerMtok: number } | null | undefined,
): number | null {
  if (!price) return null;
  const cost = (tokensIn * price.inputPerMtok + tokensOut * price.outputPerMtok) / 1_000_000;
  return Math.round(cost * 1_000_000) / 1_000_000;
}

/** "2026-12" for the UTC month of `date`. */
export function monthKey(date = new Date()): string {
  return date.toISOString().slice(0, 7);
}

export function startOfUtcMonth(date = new Date()): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}

export function startOfUtcDay(date = new Date()): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}
