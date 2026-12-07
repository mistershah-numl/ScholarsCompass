/**
 * Phase 8: projects, links and CV versions belong to their owner (no IDOR), links
 * show on both sides, versions are immutable and numbered, drafts stay drafts.
 */
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { registerUser } from "@/lib/auth/service";
import { createFromTemplate, compileVersion, deleteVersion, getVersion, saveDraft, saveDraftAsVersion, versionsOf } from "@/lib/cv";
import { db } from "@/lib/db";
import { cvs, entityLinks } from "@/lib/db/schema";
import { addLink, linksOf, removeLink } from "@/lib/links";
import { createProject, deleteProject, getProject, listProjects } from "@/lib/projects";
import { projectSchema } from "@/lib/projects/schemas";
import { createStatement, getStatement, saveEditedVersion } from "@/lib/statements";
import { upsertCatalogProfessor } from "@/lib/professors";
import { hasTestDb, resetDatabase } from "@/tests/helpers/db";

const PASSWORD = "correct horse battery staple";

describe.skipIf(!hasTestDb)("phase 8: projects, links, CVs", () => {
  let a: string;
  let b: string;
  beforeEach(async () => {
    await resetDatabase();
    delete process.env.LATEX_WORKER_URL;
    a = (await registerUser({ email: "a@example.com", name: "A", password: PASSWORD, consumeInvite: false })).id;
    b = (await registerUser({ email: "b@example.com", name: "B", password: PASSWORD, consumeInvite: false })).id;
  });

  it("projects and links are private and bidirectional", async () => {
    const p = await createProject(a, projectSchema.parse({ title: "IoT IDS", techTags: ["PyTorch"] }));
    const q = await createProject(a, projectSchema.parse({ title: "Thesis" }));
    expect(await getProject(b, p.id)).toBeNull();
    expect(await listProjects(b)).toEqual([]);
    const prof = await upsertCatalogProfessor({ fullName: "Ada Byron", university: "Example University", profileUrl: "https://cs.example.edu/ada", sources: [], verificationStatus: "verified" }, [], [], { via: "admin", actorId: null });

    await addLink(a, { type: "project", id: p.id }, { type: "professor", id: prof.id });
    await addLink(a, { type: "professor", id: prof.id }, { type: "project", id: p.id });
    expect(await db.select().from(entityLinks)).toHaveLength(1);
    expect((await linksOf(a, "professor", prof.id)).map((l) => l.title)).toEqual(["IoT IDS"]);
    expect((await linksOf(a, "project", p.id)).map((l) => l.title)).toEqual(["Ada Byron"]);
    await addLink(a, { type: "project", id: p.id }, { type: "project", id: q.id });

    // B can't link A's project, or see A's links.
    await expect(addLink(b, { type: "project", id: p.id }, { type: "professor", id: prof.id })).rejects.toThrow();
    expect(await linksOf(b, "professor", prof.id)).toEqual([]);
    // Removing on one side removes it everywhere; B can't remove A's link.
    const [link] = await linksOf(a, "professor", prof.id);
    await removeLink(b, link.linkId);
    expect(await linksOf(a, "project", p.id)).toHaveLength(2);
    await removeLink(a, link.linkId);
    expect((await linksOf(a, "project", p.id)).map((l) => l.type)).toEqual(["project"]);
    await deleteProject(a, q.id);
    expect(await linksOf(a, "project", p.id)).toEqual([]);
  });

  it("CV versions are immutable, numbered, and owned", async () => {
    const v1 = await createFromTemplate(a, "academic");
    expect(v1.number).toBe(1);
    const [line] = await db.select().from(cvs).where(eq(cvs.id, v1.cvId));
    expect(line.isBase).toBe(true);
    // No worker configured: an honest status, not a fake PDF.
    const compiled = await compileVersion(v1.id);
    expect(compiled?.compileStatus).toBe("unavailable");
    expect(compiled?.pdfKey).toBeNull();

    // Edits stay a draft until "Save version"; v1 never changes.
    const text = "text" in v1.source.files["main.tex"] ? v1.source.files["main.tex"].text : "";
    await saveDraft(a, v1.cvId, 1, { "main.tex": text.replace("\begin{document}", "\begin{document}\n% edited") });
    expect(await versionsOf(a, v1.cvId)).toHaveLength(1);
    const v2 = await saveDraftAsVersion(a, v1.cvId, "Edited");
    expect(v2.number).toBe(2);
    const again = await getVersion(a, v1.id);
    expect("text" in again!.source.files["main.tex"] && again!.source.files["main.tex"].text).toBe(text);
    expect((await db.select().from(cvs).where(eq(cvs.id, v1.cvId)))[0].draft).toBeNull();

    // B can't read or delete A's versions.
    expect(await getVersion(b, v2.id)).toBeNull();
    await expect(deleteVersion(b, v2.id)).rejects.toThrow();
    // A second template call adds to the same base CV.
    const v3 = await createFromTemplate(a, "compact");
    expect(v3.cvId).toBe(v1.cvId);
    expect(v3.number).toBe(3);
  });

  it("statements keep every version and are private", async () => {
    const s = await createStatement(a, { type: "sop", title: "SOP", target: null, wordLimit: 800, prompts: "" });
    await saveEditedVersion(a, s.id, "First draft.");
    await saveEditedVersion(a, s.id, "First draft.");
    await saveEditedVersion(a, s.id, "Second draft.");
    const found = await getStatement(a, s.id);
    expect(found?.versions.map((v) => v.number)).toEqual([2, 1]);
    expect(await getStatement(b, s.id)).toBeNull();
    await expect(saveEditedVersion(b, s.id, "hijack")).rejects.toThrow();
  });
});
