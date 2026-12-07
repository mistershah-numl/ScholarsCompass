import { readFileSync } from "node:fs";
import { join } from "node:path";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { explainLog, extractWarnings, unrepairable } from "./errors";
import { checkLatexPath, detectMain, importLatex, LatexFilesError } from "./files";

type Case = { name: string; tex: string; log: string; error?: string; expect: { first: string | null; line: number | null; unrepairable: boolean; compiles?: boolean } };
const cases = JSON.parse(readFileSync(join(process.cwd(), "tests/fixtures/latex/cases.json"), "utf8")) as Case[];

describe("problematic LaTeX fixture set (SPEC §L.5): bounded, actionable errors", () => {
  it.each(cases.filter((c) => !c.expect.compiles))("$name", (c) => {
    const errors = explainLog(c.log, c.error ?? null);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.length).toBeLessThanOrEqual(10);
    expect(errors[0].message).toBe(c.expect.first);
    expect(errors[0].line).toBe(c.expect.line);
    expect(errors[0].hint.length).toBeGreaterThan(10);
    for (const e of errors) expect(e.message.length).toBeLessThanOrEqual(200);
    expect(Boolean(unrepairable(errors))).toBe(c.expect.unrepairable);
  });

  it("a valid document yields no errors, only non-blocking warnings", () => {
    const valid = cases.find((c) => c.expect.compiles)!;
    expect(explainLog(valid.log)).toEqual([]);
    expect(extractWarnings(valid.log)).toEqual(["Some lines are too wide for the page (overfull box)."]);
  });

  it("never returns an unbounded list", () => {
    const log = Array.from({ length: 500 }, (_, i) => `./main.tex:${i + 1}: Undefined control sequence.`).join("\n");
    expect(explainLog(log).length).toBe(10);
  });
});

describe("LaTeX uploads", () => {
  const tex = "\\documentclass{article}\n\\begin{document}\nHi\n\\end{document}\n";

  it("accepts a single .tex as main.tex", () => {
    const files = importLatex("cv.tex", strToU8(tex));
    expect(files.map((f) => f.path)).toEqual(["main.tex"]);
    expect(detectMain(files).main).toBe("main.tex");
  });

  it("unzips a project, strips a top folder, and finds the main file", () => {
    const zip = zipSync({ "cv/resume.tex": strToU8(tex), "cv/sections/edu.tex": strToU8("\\section{Education}"), "cv/photo.png": new Uint8Array([0x89, 0x50, 0x4e, 0x47]), "cv/__MACOSX/x": strToU8("junk") });
    const files = importLatex("cv.zip", zip);
    expect(files.map((f) => f.path).sort()).toEqual(["photo.png", "resume.tex", "sections/edu.tex"]);
    expect(files.find((f) => f.path === "photo.png")?.text).toBeNull();
    expect(detectMain(files)).toEqual({ main: "resume.tex", candidates: ["resume.tex"] });
  });

  it("asks for the main file when several documents exist", () => {
    const zip = zipSync({ "a.tex": strToU8(tex), "b.tex": strToU8(tex) });
    expect(detectMain(importLatex("x.zip", zip)).main).toBeNull();
  });

  it("refuses unsafe paths, config files and other types", () => {
    expect(checkLatexPath("../main.tex")).not.toBeNull();
    expect(checkLatexPath("/etc/passwd.tex")).not.toBeNull();
    expect(checkLatexPath("latexmkrc")).not.toBeNull();
    expect(checkLatexPath("run.sh")).not.toBeNull();
    expect(checkLatexPath("sections/edu.tex")).toBeNull();
    expect(() => importLatex("x.zip", zipSync({ "main.tex": strToU8(tex), ".latexmkrc": strToU8("$pdflatex='sh'") }))).not.toThrow();
    expect(() => importLatex("x.zip", zipSync({ "main.tex": strToU8(tex), "latexmkrc": strToU8("$x") }))).toThrow(LatexFilesError);
    expect(() => importLatex("x.zip", zipSync({ "main.tex": strToU8(tex), "evil.sh": strToU8("rm") }))).toThrow(LatexFilesError);
    expect(() => importLatex("cv.docx", strToU8("hello"))).toThrow(LatexFilesError);
  });

  it("enforces the size and file-count limits", () => {
    expect(() => importLatex("big.tex", new Uint8Array(11 * 1024 * 1024))).toThrow(/10 MB/);
    const many = Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`f${i}.tex`, strToU8("x")]));
    expect(() => importLatex("many.zip", zipSync(many))).toThrow(/100 files/);
  });
});
