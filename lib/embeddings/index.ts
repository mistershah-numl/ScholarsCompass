import "server-only";
import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { embeddings, EMBEDDING_DIMS, type EmbeddingEntity } from "@/lib/db/schema";
import { resolveClient } from "@/lib/ai/client";
import { getModelConfig } from "@/lib/ai/models";
import { logger } from "@/lib/logger";
import type { Profile } from "@/lib/profile";

/**
 * Semantic matching with pgvector (BP §6A.1b). Embeddings use the "embedding"
 * feature's model under the normal key policy. When no embedding model is set up,
 * every caller falls back to keyword ranking and the UI says "semantic matching off".
 */

export type Embedder = (texts: string[]) => Promise<{ model: string; vectors: number[][] } | null>;

export function contentHash(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 32);
}

/** Zero-padding keeps cosine similarity exact; vectors longer than the column are not supported. */
export function padVector(v: number[]): number[] | null {
  if (v.length > EMBEDDING_DIMS || v.length === 0) return null;
  return v.length === EMBEDDING_DIMS ? v : [...v, ...new Array<number>(EMBEDDING_DIMS - v.length).fill(0)];
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/** Is an embedding model configured at all? (Keys are checked when it is used.) */
export async function semanticConfigured(): Promise<boolean> {
  return (await getModelConfig("embedding")) !== null;
}

/** An embedder for this user, or null when semantic matching is off or unavailable. */
export async function embedderFor(userId: string | null): Promise<Embedder | null> {
  if (!(await semanticConfigured())) return null;
  try {
    const client = await resolveClient(userId, "embedding");
    return async (texts) => {
      if (!texts.length) return { model: client.model, vectors: [] };
      try {
        const { embeddings: out } = await client.embed(texts.map((t) => t.slice(0, 8000)));
        return { model: client.model, vectors: out };
      } catch (error) {
        logger.warn({ err: error }, "embedding failed; falling back to keywords");
        return null;
      }
    };
  } catch {
    return null;
  }
}

export async function storeEmbedding(entityType: EmbeddingEntity, entityId: string, model: string, vector: number[], hash: string): Promise<void> {
  const padded = padVector(vector);
  if (!padded) return;
  const values = { entityType, entityId, model, dims: vector.length, embedding: padded, contentHash: hash, updatedAt: new Date() };
  await db
    .insert(embeddings)
    .values(values)
    .onConflictDoUpdate({ target: [embeddings.entityType, embeddings.entityId, embeddings.model], set: { dims: values.dims, embedding: padded, contentHash: hash, updatedAt: values.updatedAt } });
}

export async function getStoredEmbedding(entityType: EmbeddingEntity, entityId: string, model: string): Promise<{ vector: number[]; hash: string } | null> {
  const [row] = await db
    .select({ v: embeddings.embedding, hash: embeddings.contentHash, dims: embeddings.dims })
    .from(embeddings)
    .where(and(eq(embeddings.entityType, entityType), eq(embeddings.entityId, entityId), eq(embeddings.model, model)))
    .limit(1);
  return row ? { vector: row.v.slice(0, row.dims), hash: row.hash } : null;
}

/** Embed an entity only when its text changed (content hash), and return the vector. */
export async function ensureEmbedding(embed: Embedder, entityType: EmbeddingEntity, entityId: string, text: string): Promise<{ model: string; vector: number[] } | null> {
  const hash = contentHash(text);
  const probe = await embed([]);
  if (!probe) return null;
  const stored = await getStoredEmbedding(entityType, entityId, probe.model);
  if (stored && stored.hash === hash) return { model: probe.model, vector: stored.vector };
  const out = await embed([text]);
  if (!out?.vectors[0]) return null;
  await storeEmbedding(entityType, entityId, out.model, out.vectors[0], hash);
  return { model: out.model, vector: out.vectors[0] };
}

/** The text that represents a user's profile for matching (fields, skills, interests, work). */
export function profileText(p: Profile, cvText?: string | null): string {
  return [
    p.topics.length ? `Topics: ${p.topics.join(", ")}` : "",
    p.researchInterests ? `Research interests: ${p.researchInterests}` : "",
    p.skills.length ? `Skills: ${p.skills.map((s) => s.name).join(", ")}` : "",
    p.education.length ? `Education: ${p.education.map((e) => [e.level, e.field, e.thesisTitle].filter(Boolean).join(" ")).join("; ")}` : "",
    p.experiences.length ? `Experience: ${p.experiences.map((e) => [e.title, e.description].filter(Boolean).join(" ")).join("; ")}` : "",
    p.publications.length ? `Publications: ${p.publications.map((x) => x.title).join("; ")}` : "",
    // SPEC §J.3: the default CV feeds the profile embedding.
    cvText ? `CV: ${cvText.replace(/\s+/g, " ").slice(0, 3000)}` : "",
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, 8000);
}

export function professorText(p: { fullName: string; researchAreas: string[]; researchSummary: string | null; department?: string | null; workTitles?: string[] }): string {
  return [
    p.researchAreas.length ? `Research areas: ${p.researchAreas.join(", ")}` : "",
    p.researchSummary ?? "",
    p.department ? `Department: ${p.department}` : "",
    p.workTitles?.length ? `Recent papers: ${p.workTitles.slice(0, 15).join("; ")}` : "",
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, 6000);
}

export function opportunityText(o: { title: string; description: string | null; topics: string[] }): string {
  return [o.title, o.topics.length ? `Topics: ${o.topics.join(", ")}` : "", o.description ?? ""].filter(Boolean).join("\n").slice(0, 6000);
}
