import type { KeyRow } from "@/components/ai/key-table";
import { monthSpendByKey, type KeyView } from "./keys";

/** Serializable rows for the key table (no secrets, ISO dates). */
export async function toKeyRows(keys: KeyView[], options: { flagUnacknowledged?: boolean } = {}): Promise<KeyRow[]> {
  const spend = await monthSpendByKey(keys.map((k) => k.id));
  return keys.map((k) => ({
    id: k.id,
    provider: k.provider,
    label: k.label,
    last4: k.last4,
    status: k.status,
    statusMessage: k.statusMessage,
    isDefault: k.isDefault,
    monthlyCapUsd: k.monthlyCapUsd,
    preferredModel: k.preferredModel,
    monthSpendUsd: spend.get(k.id) ?? 0,
    lastUsedAt: k.lastUsedAt?.toISOString() ?? null,
    lastTestedAt: k.lastTestedAt?.toISOString() ?? null,
    needsAcknowledgement: Boolean(options.flagUnacknowledged && !k.visibilityAcknowledgedAt),
  }));
}
