import "server-only";
import { and, asc, desc, eq, inArray, isNotNull, max, sql } from "drizzle-orm";
import { getDocumentProxy } from "unpdf";
import { db } from "@/lib/db";
import { cvVersions, cvs, emailDrafts, entityLinks, projects, users } from "@/lib/db/schema";
import { setDefaultCv, uploadDocument } from "@/lib/documents";
import { removeLinksFor } from "@/lib/links";
import { compileLatex } from "@/lib/latex/compile";
import { explainLog, extractWarnings } from "@/lib/latex/errors";
import { LatexFilesError, detectMain, importLatex } from "@/lib/latex/files";
import { logger } from "@/lib/logger";
import { getProfile } from "@/lib/profile";
import { countryName } from "@/lib/profile/reference";
import { deleteObject, getObject, isStorageConfigured, putObject, signedGetUrl } from "@/lib/storage";
import type { CvFile, CvSource, CvTemplate, LatexEngine } from "./constants";
import { renderCvTemplate, type CvData } from "./templates";

/** CVs and immutable versions (SPEC §L.2–§L.5). Everything is scoped to the owner. */

export class CvError extends Error {}
export type Cv = typeof cvs.$inferSelect;
export type CvVersion = typeof cvVersions.$inferSelect;

// --- Sources from the profile -------------------------------------------------------------------

const span = (a?: string | null, b?: string | null, ongoing = false) => [a, ongoing ? "present" : b].filter(Boolean).join(" – ");

export async function cvDataFromProfile(userId: string): Promise<CvData> {
  const [p, [u], projs] = await Promise.all([
    getProfile(userId),
    db.select({ name: users.name, email: users.email }).from(users).where(eq(users.id, userId)).limit(1),
    db.select().from(projects).where(eq(projects.userId, userId)).orderBy(desc(projects.updatedAt)).limit(8),
  ]);
  const links = Object.entries(p.links ?? {})
    .filter(([, url]) => typeof url === "string" && url)
    .map(([label, url]) => ({ label: label === "scholar" ? "Google Scholar" : label === "orcid" ? "ORCID" : label.charAt(0).toUpperCase() + label.slice(1), url: url as string }));
  const skillGroups = new Map<string, string[]>();
  for (const s of p.skills) skillGroups.set(s.level || "Skills", [...(skillGroups.get(s.level || "Skills") ?? []), s.name]);
  return {
    name: p.preferredName || u?.name || "",
    email: u?.email ?? null,
    location: [p.city, p.residenceCountry ? countryName(p.residenceCountry) : null].filter(Boolean).join(", ") || null,
    links,
    summary: p.researchInterests ? p.researchInterests.slice(0, 600) : null,
    education: p.education.map((e) => ({
      degree: [e.level, e.field].filter(Boolean).join(", "),
      institution: [e.institution, e.country ? countryName(e.country) : null].filter(Boolean).join(", "),
      dates: span(e.start, e.end),
      details: [e.gpa ? `GPA ${e.gpa}${e.gpaScale ? `/${e.gpaScale}` : ""}` : "", e.thesisTitle ? `Thesis: ${e.thesisTitle}` : ""].filter(Boolean),
    })),
    experience: p.experiences.map((x) => ({
      title: x.title,
      organisation: x.organisation,
      location: x.location,
      dates: span(x.start, x.end, x.current),
      bullets: x.description
        .split(/\n+|(?<=\.)\s+(?=[A-Z])/)
        .map((s) => s.replace(/^[-•*]\s*/, "").trim())
        .filter(Boolean)
        .slice(0, 5),
    })),
    projects: projs.map((pr) => ({
      title: pr.title,
      role: pr.role ?? "",
      dates: span(pr.startDate, pr.endDate, pr.ongoing),
      bullets: pr.bullets.length ? pr.bullets : pr.summary ? [pr.summary] : [],
      tags: pr.techTags.slice(0, 8),
    })),
    publications: p.publications.map((x) => ({ text: [x.authors, x.title, x.venue, x.year, x.status && x.status !== "published" ? `(${x.status})` : ""].filter(Boolean).join(". ") })),
    skills: [...skillGroups.entries()].map(([group, items]) => ({ group: group.charAt(0).toUpperCase() + group.slice(1), items })),
    awards: p.awards.map((a) => ({ text: [a.name, a.issuer, a.year, a.amount].filter(Boolean).join(", ") })),
    tests: p.testScores.map((t) => ({ text: `${t.test}: ${t.overall}${t.sections ? ` (${t.sections})` : ""}` })),
    languages: p.languages.map((l) => [l.language, l.level].filter(Boolean).join(" (") + (l.level ? ")" : "")),
  };
}

// --- CVs and versions ---------------------------------------------------------------------------

export async function listCvs(userId: string) {
  const lines = await db.select().from(cvs).where(eq(cvs.userId, userId)).orderBy(desc(cvs.isBase), desc(cvs.updatedAt));
  const versions = lines.length
    ? await db
        .select({
          id: cvVersions.id,
          cvId: cvVersions.cvId,
          number: cvVersions.number,
          name: cvVersions.name,
          origin: cvVersions.origin,
          compileStatus: cvVersions.compileStatus,
          pages: cvVersions.pages,
          pdfKey: cvVersions.pdfKey,
          targetType: cvVersions.targetType,
          targetId: cvVersions.targetId,
          createdAt: cvVersions.createdAt,
        })
        .from(cvVersions)
        .where(eq(cvVersions.userId, userId))
        .orderBy(desc(cvVersions.number))
    : [];
  return lines.map((l) => ({ ...l, versions: versions.filter((v) => v.cvId === l.id) }));
}

export async function getCv(userId: string, cvId: string): Promise<Cv | null> {
  const [row] = await db.select().from(cvs).where(and(eq(cvs.id, cvId), eq(cvs.userId, userId))).limit(1);
  return row ?? null;
}

export async function getVersion(userId: string, versionId: string): Promise<CvVersion | null> {
  const [row] = await db.select().from(cvVersions).where(and(eq(cvVersions.id, versionId), eq(cvVersions.userId, userId))).limit(1);
  return row ?? null;
}

export async function versionsOf(userId: string, cvId: string): Promise<CvVersion[]> {
  return db.select().from(cvVersions).where(and(eq(cvVersions.cvId, cvId), eq(cvVersions.userId, userId))).orderBy(desc(cvVersions.number));
}

async function newLine(userId: string, name: string, isBase: boolean): Promise<Cv> {
  if (isBase) {
    const [existing] = await db.select().from(cvs).where(and(eq(cvs.userId, userId), eq(cvs.isBase, true))).limit(1);
    if (existing) return existing;
  }
  const [row] = await db.insert(cvs).values({ userId, name: name.slice(0, 120), isBase }).returning();
  return row;
}

/** Add an immutable version to a CV line. Numbers are allocated under a row lock. */
export async function addVersion(
  userId: string,
  cvId: string,
  input: { name: string; source: CvSource; origin: CvVersion["origin"]; parentId?: string | null; target?: { type: "opportunity" | "professor"; id: string } | null; pageTarget?: number | null; meta?: Record<string, unknown>; model?: string | null; credits?: number | null },
): Promise<CvVersion> {
  return db.transaction(async (tx) => {
    const [line] = await tx.select().from(cvs).where(and(eq(cvs.id, cvId), eq(cvs.userId, userId))).for("update");
    if (!line) throw new CvError("This CV is not available.");
    const [m] = await tx.select({ n: max(cvVersions.number) }).from(cvVersions).where(eq(cvVersions.cvId, cvId));
    const [row] = await tx
      .insert(cvVersions)
      .values({
        cvId,
        userId,
        number: (m?.n ?? 0) + 1,
        name: input.name.slice(0, 120),
        source: input.source,
        engine: input.source.engine,
        origin: input.origin,
        parentId: input.parentId ?? null,
        targetType: input.target?.type ?? null,
        targetId: input.target?.id ?? null,
        pageTarget: input.pageTarget ?? null,
        meta: input.meta ?? {},
        model: input.model ?? null,
        credits: input.credits ?? null,
      })
      .returning();
    await tx.update(cvs).set({ updatedAt: new Date() }).where(eq(cvs.id, cvId));
    return row;
  });
}

export async function createFromTemplate(userId: string, template: CvTemplate, asBase = true): Promise<CvVersion> {
  const data = await cvDataFromProfile(userId);
  const line = await newLine(userId, asBase ? "Base CV" : "CV", asBase);
  return addVersion(userId, line.id, { name: `From template`, source: { main: "main.tex", engine: "pdflatex", files: { "main.tex": { text: renderCvTemplate(template, data) } } }, origin: "template", meta: { template } });
}

/** Upload LaTeX (a .tex or a .zip). Binary assets go to object storage; text stays in the version. */
export async function importLatexCv(userId: string, input: { filename: string; bytes: Uint8Array; main?: string | null; engine?: LatexEngine; asBase: boolean; name?: string }): Promise<CvVersion | { needsMain: string[] }> {
  let files;
  try {
    files = importLatex(input.filename, input.bytes);
  } catch (error) {
    if (error instanceof LatexFilesError) throw new CvError(error.message);
    throw error;
  }
  const detected = detectMain(files);
  const main = input.main && files.some((f) => f.path === input.main) ? input.main : detected.main;
  if (!main) return { needsMain: detected.candidates.length ? detected.candidates : files.filter((f) => f.path.endsWith(".tex")).map((f) => f.path) };
  const binaries = files.filter((f) => f.text === null);
  if (binaries.length && !isStorageConfigured()) throw new CvError("This project has images or fonts, which need file storage. Ask the administrator to set it up, or upload only .tex files.");
  const line = await newLine(userId, input.name || (input.asBase ? "Base CV" : input.filename.replace(/\.(zip|tex)$/i, "")), input.asBase);
  const out: Record<string, CvFile> = {};
  for (const f of files) {
    if (f.text !== null) out[f.path] = { text: f.text };
    else {
      const key = `${userId}/cvs/${line.id}/assets/${crypto.randomUUID()}-${f.path.replace(/\//g, "_")}`;
      await putObject(key, f.bytes, "application/octet-stream");
      out[f.path] = { key, size: f.bytes.byteLength };
    }
  }
  return addVersion(userId, line.id, { name: "Uploaded", source: { main, engine: input.engine ?? (/\\usepackage(\[[^\]]*\])?\{fontspec\}/.test(out[main] && "text" in out[main] ? out[main].text : "") ? "xelatex" : "pdflatex"), files: out }, origin: "upload" });
}

/** Unsaved edits: one draft per CV (SPEC §L.4). */
export async function saveDraft(userId: string, cvId: string, basedOn: number, files: Record<string, string>): Promise<void> {
  const line = await getCv(userId, cvId);
  if (!line) throw new CvError("This CV is not available.");
  const [base] = await db.select().from(cvVersions).where(and(eq(cvVersions.cvId, cvId), eq(cvVersions.number, basedOn))).limit(1);
  if (!base) throw new CvError("That version doesn't exist.");
  const merged: Record<string, CvFile> = { ...base.source.files };
  for (const [path, text] of Object.entries(files)) if (path in merged && "text" in merged[path]) merged[path] = { text: text.slice(0, 500_000) };
  await db.update(cvs).set({ draft: { source: { ...base.source, files: merged }, basedOn, savedAt: new Date().toISOString() } }).where(eq(cvs.id, cvId));
}

export async function discardDraft(userId: string, cvId: string): Promise<void> {
  await db.update(cvs).set({ draft: null }).where(and(eq(cvs.id, cvId), eq(cvs.userId, userId)));
}

/** "Save version": the draft becomes a new immutable version. */
export async function saveDraftAsVersion(userId: string, cvId: string, name: string): Promise<CvVersion> {
  const line = await getCv(userId, cvId);
  if (!line?.draft) throw new CvError("There are no unsaved edits.");
  const [parent] = await db.select({ id: cvVersions.id }).from(cvVersions).where(and(eq(cvVersions.cvId, cvId), eq(cvVersions.number, line.draft.basedOn))).limit(1);
  const v = await addVersion(userId, cvId, { name: name || "Edited", source: line.draft.source, origin: "edit", parentId: parent?.id ?? null });
  await db.update(cvs).set({ draft: null }).where(eq(cvs.id, cvId));
  return v;
}

export async function duplicateVersion(userId: string, versionId: string): Promise<CvVersion> {
  const v = await getVersion(userId, versionId);
  if (!v) throw new CvError("This version is not available.");
  return addVersion(userId, v.cvId, { name: `${v.name} (copy)`, source: v.source, origin: "edit", parentId: v.id, target: v.targetType && v.targetId ? { type: v.targetType, id: v.targetId } : null, pageTarget: v.pageTarget });
}

export async function renameVersion(userId: string, versionId: string, name: string): Promise<void> {
  const r = await db.update(cvVersions).set({ name: name.trim().slice(0, 120) || "Untitled" }).where(and(eq(cvVersions.id, versionId), eq(cvVersions.userId, userId))).returning({ id: cvVersions.id });
  if (!r.length) throw new CvError("This version is not available.");
}

export async function renameCv(userId: string, cvId: string, name: string): Promise<void> {
  await db.update(cvs).set({ name: name.trim().slice(0, 120) || "CV" }).where(and(eq(cvs.id, cvId), eq(cvs.userId, userId)));
}

/** Sent emails that reference a version (a delete warning, SPEC §L.4). */
export async function sentEmailsUsing(userId: string, versionId: string): Promise<number> {
  const links = await db
    .select({ a: entityLinks.aId, b: entityLinks.bId, at: entityLinks.aType })
    .from(entityLinks)
    .where(and(eq(entityLinks.userId, userId), sql`((${entityLinks.aType} = 'cv_version' and ${entityLinks.aId} = ${versionId} and ${entityLinks.bType} = 'email_draft') or (${entityLinks.bType} = 'cv_version' and ${entityLinks.bId} = ${versionId} and ${entityLinks.aType} = 'email_draft'))`));
  const draftIds = links.map((l) => (l.at === "email_draft" ? l.a : l.b));
  if (!draftIds.length) return 0;
  const sent = await db.select({ id: emailDrafts.id }).from(emailDrafts).where(and(inArray(emailDrafts.id, draftIds), isNotNull(emailDrafts.sentAt)));
  return sent.length;
}

async function deleteVersionFiles(v: Pick<CvVersion, "pdfKey" | "source">, keepKeys: Set<string>) {
  if (v.pdfKey) await deleteObject(v.pdfKey).catch(() => undefined);
  for (const f of Object.values(v.source.files)) if ("key" in f && !keepKeys.has(f.key)) await deleteObject(f.key).catch(() => undefined);
}

export async function deleteVersion(userId: string, versionId: string): Promise<void> {
  const v = await getVersion(userId, versionId);
  if (!v) throw new CvError("This version is not available.");
  await db.delete(cvVersions).where(eq(cvVersions.id, versionId));
  await removeLinksFor(userId, "cv_version", versionId);
  const others = await db.select({ source: cvVersions.source }).from(cvVersions).where(eq(cvVersions.cvId, v.cvId));
  const keep = new Set(others.flatMap((o) => Object.values(o.source.files).flatMap((f) => ("key" in f ? [f.key] : []))));
  await deleteVersionFiles(v, keep);
  if (!others.length) await db.delete(cvs).where(eq(cvs.id, v.cvId));
}

export async function deleteCv(userId: string, cvId: string): Promise<void> {
  const versions = await versionsOf(userId, cvId);
  for (const v of versions) await deleteVersion(userId, v.id);
  await db.delete(cvs).where(and(eq(cvs.id, cvId), eq(cvs.userId, userId)));
}

// --- Compile ------------------------------------------------------------------------------------

async function filesForWorker(source: CvSource): Promise<Record<string, { text: string } | { base64: string }>> {
  const out: Record<string, { text: string } | { base64: string }> = {};
  for (const [path, f] of Object.entries(source.files)) {
    if ("text" in f) out[path] = { text: f.text };
    else {
      const obj = await getObject(f.key);
      if (!obj) throw new CvError(`The file ${path} is missing from storage. Upload the project again.`);
      out[path] = { base64: Buffer.from(obj.body).toString("base64") };
    }
  }
  return out;
}

async function pageCount(pdf: Uint8Array): Promise<number | null> {
  try {
    const doc = await getDocumentProxy(new Uint8Array(pdf));
    return doc.numPages;
  } catch {
    return null;
  }
}

/** Compile one version with the sandboxed worker and store the PDF (SPEC §L.5). */
export async function compileVersion(versionId: string): Promise<CvVersion | null> {
  const [v] = await db.select().from(cvVersions).where(eq(cvVersions.id, versionId)).limit(1);
  if (!v) return null;
  await db.update(cvVersions).set({ compileStatus: "compiling" }).where(eq(cvVersions.id, versionId));
  try {
    const result = await compileLatex({ main: v.source.main, engine: v.engine, files: await filesForWorker(v.source) });
    if (!result.ok) {
      const errors = explainLog(result.log, result.error);
      const [row] = await db
        .update(cvVersions)
        .set({ compileStatus: result.unavailable ? "unavailable" : "failed", compileError: result.error, errors, warnings: extractWarnings(result.log), log: result.log.slice(-24_000), durationMs: result.durationMs, compiledAt: new Date() })
        .where(eq(cvVersions.id, versionId))
        .returning();
      return row;
    }
    let pdfKey: string | null = null;
    if (isStorageConfigured()) {
      pdfKey = `${v.userId}/cvs/${v.cvId}/v${v.number}-${v.id}.pdf`;
      await putObject(pdfKey, result.pdf, "application/pdf");
    }
    const [row] = await db
      .update(cvVersions)
      .set({
        compileStatus: "ok",
        compileError: pdfKey ? null : "Compiled, but the PDF can't be kept because file storage is not set up.",
        errors: [],
        warnings: extractWarnings(result.log),
        log: result.log.slice(-24_000),
        pdfKey,
        pdfBytes: result.pdf.byteLength,
        pages: await pageCount(result.pdf),
        durationMs: result.durationMs,
        compiledAt: new Date(),
      })
      .where(eq(cvVersions.id, versionId))
      .returning();
    return row;
  } catch (error) {
    const message = error instanceof CvError ? error.message : "Compilation could not run.";
    if (!(error instanceof CvError)) logger.warn({ err: error, versionId }, "cv compile failed");
    const [row] = await db.update(cvVersions).set({ compileStatus: "failed", compileError: message, compiledAt: new Date() }).where(eq(cvVersions.id, versionId)).returning();
    return row;
  }
}

export async function versionPdfUrl(userId: string, versionId: string, download = false): Promise<string> {
  const v = await getVersion(userId, versionId);
  if (!v?.pdfKey) throw new CvError("There is no PDF for this version yet.");
  const [line] = await db.select({ name: cvs.name }).from(cvs).where(eq(cvs.id, v.cvId));
  return signedGetUrl(v.pdfKey, 300, download ? `${(line?.name ?? "CV").replace(/[^\w.-]+/g, "_")}-v${v.number}.pdf` : undefined);
}

export async function versionPdf(userId: string, versionId: string): Promise<{ bytes: Uint8Array; name: string } | null> {
  const v = await getVersion(userId, versionId);
  if (!v?.pdfKey) return null;
  const obj = await getObject(v.pdfKey);
  const [line] = await db.select({ name: cvs.name }).from(cvs).where(eq(cvs.id, v.cvId));
  return obj ? { bytes: obj.body, name: `${(line?.name ?? "CV").replace(/[^\w.-]+/g, "_")}-v${v.number}.pdf` } : null;
}

/** "Set as default CV": the PDF goes to Documents and becomes the default CV (SPEC §L.4). */
export async function setVersionAsDefaultCv(userId: string, versionId: string): Promise<string> {
  const pdf = await versionPdf(userId, versionId);
  if (!pdf) throw new CvError("Compile this version first.");
  const doc = await uploadDocument(userId, { filename: pdf.name, bytes: pdf.bytes, category: "cv" });
  await setDefaultCv(userId, doc.id);
  return doc.id;
}

export async function mainText(v: Pick<CvVersion, "source">): Promise<string> {
  const f = v.source.files[v.source.main];
  return f && "text" in f ? f.text : "";
}

export async function baseVersion(userId: string): Promise<CvVersion | null> {
  const [line] = await db.select().from(cvs).where(and(eq(cvs.userId, userId), eq(cvs.isBase, true))).limit(1);
  if (!line) return null;
  const [v] = await db.select().from(cvVersions).where(eq(cvVersions.cvId, line.id)).orderBy(desc(cvVersions.number)).limit(1);
  return v ?? null;
}

export async function allVersionsBrief(userId: string) {
  return db
    .select({ id: cvVersions.id, cvId: cvVersions.cvId, cvName: cvs.name, number: cvVersions.number, name: cvVersions.name, compileStatus: cvVersions.compileStatus, pdfKey: cvVersions.pdfKey, pages: cvVersions.pages, targetType: cvVersions.targetType, targetId: cvVersions.targetId, createdAt: cvVersions.createdAt })
    .from(cvVersions)
    .innerJoin(cvs, eq(cvs.id, cvVersions.cvId))
    .where(eq(cvVersions.userId, userId))
    .orderBy(desc(cvVersions.createdAt), asc(cvVersions.number));
}
