import "server-only";
import { strToU8, zipSync } from "fflate";
import { and, desc, eq, isNotNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { cvVersions, dataExports, documentFiles, documents } from "@/lib/db/schema";
import { logger } from "@/lib/logger";
import { notify } from "@/lib/notifications";
import { getObject, isStorageConfigured, putObject, signedGetUrl } from "@/lib/storage";
import { exportUserData } from "./index";

/**
 * "Export my data" as a ZIP (SPEC §O.3): JSON of every user-owned record, every
 * uploaded file version and generated PDF, and a README. Built in the background;
 * downloadable for 24 hours.
 */

const README = `Scholar Compass data export

data.json      Every record you own: account, profile, saved opportunities and professors, outreach,
               drafts, projects, CVs, statements, documents (metadata and extracted text), chats,
               credits and payments, notifications and your activity log.
files/         Every uploaded document version, named <document>/<version>-<name>.
cvs/           Every compiled CV version as PDF.

API key values, passwords, two-factor secrets and mailbox tokens are never exported.
`;

export async function requestExport(userId: string): Promise<{ id: string } | { error: string }> {
  if (!isStorageConfigured()) return { error: "File storage is not set up on this site, so a ZIP can't be built. Use the JSON download instead." };
  const [busy] = await db.select({ id: dataExports.id }).from(dataExports).where(and(eq(dataExports.userId, userId), eq(dataExports.status, "building"))).limit(1);
  if (busy) return { error: "An export is already being built." };
  const [row] = await db.insert(dataExports).values({ userId }).returning({ id: dataExports.id });
  return row;
}

export async function buildExport(exportId: string): Promise<void> {
  const [job] = await db.select().from(dataExports).where(eq(dataExports.id, exportId)).limit(1);
  if (!job || job.status === "ready") return;
  await db.update(dataExports).set({ status: "building" }).where(eq(dataExports.id, exportId));
  try {
    const data = await exportUserData(job.userId);
    const files: Record<string, Uint8Array> = { "README.txt": strToU8(README), "data.json": strToU8(JSON.stringify(data, null, 2)) };
    const docs = await db
      .select({ docId: documents.id, docName: documents.name, version: documentFiles.version, key: documentFiles.storageKey, name: documentFiles.originalName })
      .from(documentFiles)
      .innerJoin(documents, eq(documents.id, documentFiles.documentId))
      .where(eq(documents.userId, job.userId));
    for (const d of docs) {
      const obj = await getObject(d.key);
      if (obj) files[`files/${d.docName.replace(/[^\w.-]+/g, "_").slice(0, 60)}-${d.docId.slice(0, 8)}/v${d.version}-${d.name.replace(/[^\w.-]+/g, "_")}`] = obj.body;
    }
    const pdfs = await db.select({ id: cvVersions.id, number: cvVersions.number, name: cvVersions.name, key: cvVersions.pdfKey }).from(cvVersions).where(and(eq(cvVersions.userId, job.userId), isNotNull(cvVersions.pdfKey)));
    for (const p of pdfs) {
      const obj = await getObject(p.key!);
      if (obj) files[`cvs/${p.name.replace(/[^\w.-]+/g, "_").slice(0, 60)}-v${p.number}-${p.id.slice(0, 8)}.pdf`] = obj.body;
    }
    const zip = zipSync(files, { level: 6 });
    const key = `${job.userId}/exports/${exportId}.zip`;
    await putObject(key, zip, "application/zip");
    await db.update(dataExports).set({ status: "ready", storageKey: key, sizeBytes: zip.byteLength, expiresAt: new Date(Date.now() + 24 * 3600_000), meta: { files: docs.length, pdfs: pdfs.length } }).where(eq(dataExports.id, exportId));
    await notify(job.userId, { kind: "export.ready", title: "Your data export is ready", body: "Download it within 24 hours from Settings → Data and privacy.", link: "/dashboard/settings/data" });
  } catch (error) {
    logger.error({ err: error, exportId }, "data export failed");
    await db.update(dataExports).set({ status: "failed", error: "The export could not be built. Try again later." }).where(eq(dataExports.id, exportId));
  }
}

export async function listExports(userId: string) {
  return db.select().from(dataExports).where(eq(dataExports.userId, userId)).orderBy(desc(dataExports.createdAt)).limit(5);
}

/** A fresh 5-minute link while the export is within its 24 hours. */
export async function exportDownloadUrl(userId: string, id: string): Promise<string | null> {
  const [e] = await db.select().from(dataExports).where(and(eq(dataExports.id, id), eq(dataExports.userId, userId))).limit(1);
  if (!e || e.status !== "ready" || !e.storageKey || !e.expiresAt || e.expiresAt < new Date()) return null;
  return signedGetUrl(e.storageKey, 300, `scholar-compass-export-${e.createdAt.toISOString().slice(0, 10)}.zip`);
}
