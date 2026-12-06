import { index, integer, pgTable, text, timestamp, uniqueIndex, uuid, vector } from "drizzle-orm/pg-core";

export const EMBEDDING_DIMS = 1536;
export const EMBEDDING_ENTITIES = ["profile", "professor", "opportunity"] as const;
export type EmbeddingEntity = (typeof EMBEDDING_ENTITIES)[number];

/**
 * Semantic vectors (BP §6A.1b). Shorter vectors are zero-padded to 1536 dims, which
 * keeps cosine similarity exact; rows are only ever compared within one model.
 * Re-embedded only when content_hash changes.
 */
export const embeddings = pgTable(
  "embeddings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    entityType: text("entity_type", { enum: EMBEDDING_ENTITIES }).notNull(),
    entityId: uuid("entity_id").notNull(),
    model: text("model").notNull(),
    dims: integer("dims").notNull(),
    embedding: vector("embedding", { dimensions: EMBEDDING_DIMS }).notNull(),
    contentHash: text("content_hash").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("embeddings_entity_model_uq").on(t.entityType, t.entityId, t.model),
    index("embeddings_hnsw_idx").using("hnsw", t.embedding.op("vector_cosine_ops")),
  ],
);
