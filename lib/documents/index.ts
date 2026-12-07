import "server-only";
import { createHash } from "node:crypto";
import { and, asc, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { documentFiles, documentLabels, documents, documentTexts, emailDrafts } from "@/lib/db/schema";
import { readSettingsFresh } from "@/lib/settings";
import { deleteObject, isStorageConfigured, putObject, signedGetUrl } from "@/lib/storage";
import { DOC_CATEGORIES, type DocCategory } from "./constants";
import { detectDocument, displayName, safeFileName } from "./detect";
import { parseDocumentSettings } from "./settings";

/** Documents library (SPEC §J). Every query is scoped to the owner. */

export class DocumentError extends Error {}
export type Document = typeof documents.$inferSelect;

export async function documentLimits(userId: string): Promise<{ maxFileBytes: number; quotaBytes: number }> {
  const s = parseDocumentSettings((await readSettingsFresh()).documents);
  const planQuotaMb = await planStorageQuotaMb(userId);
  return { maxFileBytes: s.maxFileMb * 1024 * 1024, quotaBytes: (planQuotaMb ?? s.defaultQuotaMb) * 1024 * 1024 };
}

/** The storage quota of the user's active plan, if any (Phase 9 sets it). */
let planQuotaLookup: (userId: string) => Promise<number | null> = async () => null;
export function setPlanQuotaLookup(fn: (userId: string) => Promise<number | null>) {
  planQuotaLookup = fn;
}
async function planStorageQuotaMb(userId: string) {
  return planQuotaLookup(userId);
}

export async function storageUsed(userId: string): Promise<number> {
  const [r] = await db
    .select({ n: sql<string>`coalesce(sum(${documentFiles.sizeBytes}), 0)` })
    .from(documentFiles)
    .innerJoin(documents, eq(documents.id, documentFiles.documentId))
    .where(eq(documents.userId, userId));
  return Number(r?.n ?? 0);
}

const sha256 = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const keyFor = (userId: string, docId: string, version: number, name: string) => `${userId}/documents/${docId}/v${version}-${name}`;

async function checkUpload(userId: string, bytes: Uint8Array, filename: string) {
  if (!isStorageConfigured()) throw new DocumentError("File storage is not set up on this site, so documents can't be uploaded yet.");
  const limits = await documentLimits(userId);
  if (bytes.byteLength > limits.maxFileBytes) throw new DocumentError(`The file is larger than ${Math.round(limits.maxFileBytes / 1024 / 1024)} MB.`);
  const detected = detectDocument(bytes, filename);
  if (!detected) throw new DocumentError("This file type isn't supported. Upload a PDF, DOCX, TXT, MD, TEX, PNG, JPG or WEBP file.");
  if ((await storageUsed(userId)) + bytes.byteLength > limits.quotaBytes) throw new DocumentError("Your storage is full. Delete documents or older file versions first.");
  return detected;
}

export async function rememberLabel(userId: string, label: string | null) {
  if (!label) return;
  await db.insert(documentLabels).values({ userId, label: label.slice(0, 60) }).onConflictDoNothing();
}

export async function customLabels(userId: string): Promise<string[]> {
  return (await db.select({ label: documentLabels.label }).from(documentLabels).where(eq(documentLabels.userId, userId)).orderBy(asc(documentLabels.label))).map((r) => r.label);
}

export async function uploadDocument(
  userId: string,
  input: { filename: string; bytes: Uint8Array; category: DocCategory; customLabel?: string | null; skipExtraction?: boolean },
): Promise<Document> {
  if (!DOC_CATEGORIES.includes(input.category)) throw new DocumentError("Pick a category.");
  const detected = await checkUpload(userId, input.bytes, input.filename);
  const name = displayName(input.filename);
  const id = crypto.randomUUID();
  const key = keyFor(userId, id, 1, safeFileName(name, detected.ext));
  await putObject(key, input.bytes, detected.mime);
  const label = input.category === "other" ? (input.customLabel?.trim() || null) : null;
  try {
    const doc = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(documents)
        .values({
          id,
          userId,
          name,
          category: input.category,
          customLabel: label,
          kind: detected.kind,
          mimeType: detected.mime,
          storageKey: key,
          sizeBytes: input.bytes.byteLength,
          skipExtraction: Boolean(input.skipExtraction),
          status: input.skipExtraction ? "ready" : "queued",
          statusReason: input.skipExtraction ? "Text extraction skipped at your request." : null,
        })
        .returning();
      await tx.insert(documentFiles).values({ documentId: id, version: 1, storageKey: key, mimeType: detected.mime, sizeBytes: input.bytes.byteLength, sha256: sha256(input.bytes), originalName: name });
      return row;
    });
    await rememberLabel(userId, label);
    return doc;
  } catch (error) {
    await deleteObject(key).catch(() => undefined);
    throw error;
  }
}

/** Replace the file: a new version; the old one is kept (SPEC §J.3). */
export async function replaceDocumentFile(userId: string, docId: string, filename: string, bytes: Uint8Array): Promise<Document> {
  const doc = await getDocument(userId, docId);
  if (!doc) throw new DocumentError("This document is not available.");
  const detected = await checkUpload(userId, bytes, filename);
  const version = doc.fileVersion + 1;
  const name = displayName(filename);
  const key = keyFor(userId, docId, version, safeFileName(name, detected.ext));
  await putObject(key, bytes, detected.mime);
  return db.transaction(async (tx) => {
    await tx.insert(documentFiles).values({ documentId: docId, version, storageKey: key, mimeType: detected.mime, sizeBytes: bytes.byteLength, sha256: sha256(bytes), originalName: name });
    const [row] = await tx
      .update(documents)
      .set({ fileVersion: version, storageKey: key, mimeType: detected.mime, kind: detected.kind, sizeBytes: bytes.byteLength, pages: null, status: doc.skipExtraction ? "ready" : "queued", statusReason: null, updatedAt: new Date() })
      .where(eq(documents.id, docId))
      .returning();
    return row;
  });
}

export async function getDocument(userId: string, id: string): Promise<Document | null> {
  const [row] = await db.select().from(documents).where(and(eq(documents.id, id), eq(documents.userId, userId))).limit(1);
  return row ?? null;
}

export type DocFilters = { q?: string; category?: DocCategory; sort?: "recent" | "name" };

export async function listDocuments(userId: string, f: DocFilters = {}) {
  const where = [eq(documents.userId, userId)];
  if (f.category) where.push(eq(documents.category, f.category));
  if (f.q?.trim()) {
    const like = `%${f.q.trim().replace(/[%_\\]/g, "\\$&")}%`;
    where.push(or(ilike(documents.name, like), ilike(documents.customLabel, like), ilike(documents.text, like))!);
  }
  return db
    .select({
      id: documents.id,
      name: documents.name,
      category: documents.category,
      customLabel: documents.customLabel,
      kind: documents.kind,
      sizeBytes: documents.sizeBytes,
      pages: documents.pages,
      status: documents.status,
      isDefaultCv: documents.isDefaultCv,
      fileVersion: documents.fileVersion,
      createdAt: documents.createdAt,
      updatedAt: documents.updatedAt,
      chars: sql<number>`coalesce(length(${documents.text}), 0)::int`,
    })
    .from(documents)
    .where(and(...where))
    .orderBy(f.sort === "name" ? asc(sql`lower(${documents.name})`) : desc(documents.createdAt))
    .limit(500);
}

export async function documentVersions(userId: string, docId: string) {
  if (!(await getDocument(userId, docId))) throw new DocumentError("This document is not available.");
  const [files, texts] = await Promise.all([
    db.select().from(documentFiles).where(eq(documentFiles.documentId, docId)).orderBy(desc(documentFiles.version)),
    db
      .select({ id: documentTexts.id, version: documentTexts.version, source: documentTexts.source, createdAt: documentTexts.createdAt, chars: sql<number>`length(${documentTexts.text})::int` })
      .from(documentTexts)
      .where(eq(documentTexts.documentId, docId))
      .orderBy(desc(documentTexts.version)),
  ]);
  return { files, texts };
}

/** Save a new text version and make it current. */
export async function saveTextVersion(docId: string, source: "extracted" | "ocr" | "edited", text: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [d] = await tx.select({ v: documents.textVersion }).from(documents).where(eq(documents.id, docId)).for("update");
    const version = (d?.v ?? 0) + 1;
    await tx.insert(documentTexts).values({ documentId: docId, version, source, text });
    await tx.update(documents).set({ text, textVersion: version, textSource: source, updatedAt: new Date() }).where(eq(documents.id, docId));
  });
}

export async function editDocumentText(userId: string, docId: string, text: string): Promise<void> {
  const doc = await getDocument(userId, docId);
  if (!doc) throw new DocumentError("This document is not available.");
  if (text === (doc.text ?? "")) return;
  await saveTextVersion(docId, "edited", text.slice(0, 1_000_000));
}

export async function restoreTextVersion(userId: string, docId: string, version: number): Promise<void> {
  if (!(await getDocument(userId, docId))) throw new DocumentError("This document is not available.");
  const [t] = await db.select().from(documentTexts).where(and(eq(documentTexts.documentId, docId), eq(documentTexts.version, version))).limit(1);
  if (!t) throw new DocumentError("That version doesn't exist.");
  await saveTextVersion(docId, "edited", t.text);
}

export async function updateDocumentMeta(userId: string, docId: string, input: { name: string; category: DocCategory; customLabel: string; notes: string }): Promise<void> {
  const doc = await getDocument(userId, docId);
  if (!doc) throw new DocumentError("This document is not available.");
  const label = input.category === "other" ? input.customLabel.trim() || null : null;
  await db
    .update(documents)
    .set({ name: input.name.trim().slice(0, 200) || doc.name, category: input.category, customLabel: label, notes: input.notes.trim() || null, updatedAt: new Date() })
    .where(eq(documents.id, docId));
  await rememberLabel(userId, label);
}

export async function setDefaultCv(userId: string, docId: string | null): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.update(documents).set({ isDefaultCv: false }).where(and(eq(documents.userId, userId), eq(documents.isDefaultCv, true)));
    if (docId) {
      const r = await tx.update(documents).set({ isDefaultCv: true }).where(and(eq(documents.id, docId), eq(documents.userId, userId))).returning({ id: documents.id });
      if (!r.length) throw new DocumentError("This document is not available.");
    }
  });
}

export async function defaultCv(userId: string): Promise<Document | null> {
  const [row] = await db.select().from(documents).where(and(eq(documents.userId, userId), eq(documents.isDefaultCv, true))).limit(1);
  return row ?? null;
}

/** Where a document is mentioned: draft attachments with its name (links come from item_links in Phase 8). */
export async function documentUsage(userId: string, doc: Pick<Document, "name">) {
  const drafts = await db
    .select({ id: emailDrafts.id, professorId: emailDrafts.professorId, subject: emailDrafts.subject, sentAt: emailDrafts.sentAt })
    .from(emailDrafts)
    .where(and(eq(emailDrafts.userId, userId), sql`${doc.name} = any(${emailDrafts.attachments})`))
    .limit(50);
  return { drafts };
}

/** Delete the document, every file version and every text version. */
export async function deleteDocument(userId: string, docId: string): Promise<void> {
  const doc = await getDocument(userId, docId);
  if (!doc) throw new DocumentError("This document is not available.");
  const files = await db.select({ key: documentFiles.storageKey }).from(documentFiles).where(eq(documentFiles.documentId, docId));
  await db.delete(documents).where(eq(documents.id, docId));
  for (const f of files) await deleteObject(f.key).catch(() => undefined);
}

/** A short-lived link to view or download one version (SPEC §J.3: at most 5 minutes). */
export async function documentFileUrl(userId: string, docId: string, version?: number, download = false): Promise<string> {
  const doc = await getDocument(userId, docId);
  if (!doc) throw new DocumentError("This document is not available.");
  const [file] = await db
    .select()
    .from(documentFiles)
    .where(and(eq(documentFiles.documentId, docId), eq(documentFiles.version, version ?? doc.fileVersion)))
    .limit(1);
  if (!file) throw new DocumentError("That version doesn't exist.");
  return signedGetUrl(file.storageKey, 300, download ? file.originalName : undefined);
}

/** Documents the chat paperclip can attach: the user's own, ready, with text. */
export async function attachableDocuments(userId: string) {
  return db
    .select({ id: documents.id, name: documents.name, category: documents.category })
    .from(documents)
    .where(and(eq(documents.userId, userId), eq(documents.status, "ready"), sql`${documents.text} is not null and length(${documents.text}) > 0`))
    .orderBy(desc(documents.updatedAt))
    .limit(200);
}

/** An excerpt of the user's own document: around the first match of `query`, else the start. */
export async function documentExcerpt(userId: string, docId: string, query?: string, size = 6000): Promise<{ name: string; excerpt: string } | null> {
  const doc = await getDocument(userId, docId);
  if (!doc || !doc.text) return null;
  const text = doc.text;
  let start = 0;
  if (query?.trim()) {
    const i = text.toLowerCase().indexOf(query.trim().toLowerCase());
    if (i > 0) start = Math.max(0, i - Math.floor(size / 3));
  }
  return { name: doc.name, excerpt: text.slice(start, start + size) };
}

export async function documentsByIds(userId: string, ids: string[]) {
  if (!ids.length) return [];
  return db.select().from(documents).where(and(eq(documents.userId, userId), inArray(documents.id, ids)));
}
