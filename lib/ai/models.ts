import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { modelConfigs, modelPrices } from "@/lib/db/schema";
import {
  AI_FEATURES,
  DEFAULT_MAX_OUTPUT_TOKENS,
  DEFAULT_TIMEOUT_MS,
  SEED_DEFAULT_MODELS,
  type AiFeature,
  type AiProvider,
} from "./constants";

export type ModelConfig = {
  feature: AiFeature;
  provider: AiProvider;
  model: string;
  temperature: number | null;
  maxOutputTokens: number;
  timeoutMs: number;
  /** True when no row is saved and this comes from the seed default. */
  isDefault: boolean;
};

function seedDefault(feature: AiFeature): ModelConfig | null {
  // Anthropic has no embedding models, so embeddings have no seed default.
  if (feature === "embedding") return null;
  const model = SEED_DEFAULT_MODELS.anthropic;
  if (!model) return null;
  return { feature, provider: "anthropic", model, temperature: null, maxOutputTokens: DEFAULT_MAX_OUTPUT_TOKENS, timeoutMs: DEFAULT_TIMEOUT_MS, isDefault: true };
}

export async function getModelConfig(feature: AiFeature): Promise<ModelConfig | null> {
  const [row] = await db.select().from(modelConfigs).where(eq(modelConfigs.feature, feature)).limit(1);
  if (!row) return seedDefault(feature);
  return { ...row, feature, provider: row.provider as AiProvider, isDefault: false };
}

export async function listModelConfigs(): Promise<Record<AiFeature, ModelConfig | null>> {
  const rows = await db.select().from(modelConfigs);
  const byFeature = new Map(rows.map((r) => [r.feature, r]));
  return Object.fromEntries(
    AI_FEATURES.map((feature) => {
      const row = byFeature.get(feature);
      return [feature, row ? { ...row, feature, provider: row.provider as AiProvider, isDefault: false } : seedDefault(feature)];
    }),
  ) as Record<AiFeature, ModelConfig | null>;
}

export async function saveModelConfig(
  feature: AiFeature,
  config: { provider: AiProvider; model: string; temperature: number | null; maxOutputTokens: number; timeoutMs: number },
  actorId: string | null,
): Promise<void> {
  const values = { ...config, model: config.model.trim(), updatedAt: new Date(), updatedBy: actorId };
  await db.insert(modelConfigs).values({ feature, ...values }).onConflictDoUpdate({ target: modelConfigs.feature, set: values });
}

export type ModelPrice = { provider: string; model: string; inputPerMtok: number; outputPerMtok: number };

export async function getPrice(provider: string, model: string): Promise<ModelPrice | null> {
  const [row] = await db
    .select()
    .from(modelPrices)
    .where(and(eq(modelPrices.provider, provider), eq(modelPrices.model, model)))
    .limit(1);
  return row ?? null;
}

export async function listPrices(): Promise<ModelPrice[]> {
  return db.select().from(modelPrices).orderBy(modelPrices.provider, modelPrices.model);
}

export async function upsertPrice(price: ModelPrice): Promise<void> {
  const values = { inputPerMtok: price.inputPerMtok, outputPerMtok: price.outputPerMtok, updatedAt: new Date() };
  await db
    .insert(modelPrices)
    .values({ provider: price.provider, model: price.model.trim(), ...values })
    .onConflictDoUpdate({ target: [modelPrices.provider, modelPrices.model], set: values });
}

export async function deletePrice(provider: string, model: string): Promise<void> {
  await db.delete(modelPrices).where(and(eq(modelPrices.provider, provider), eq(modelPrices.model, model)));
}
