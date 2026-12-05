import { describe, expect, it } from "vitest";
import { checkPath, extractErrors, latexmkArgs, validateCompileRequest } from "./lib.mjs";

describe("checkPath", () => {
  it.each(["main.tex", "sections/education.tex", "img/photo.png", "refs.bib", "awesome-cv.cls"])("accepts %s", (p) => {
    expect(checkPath(p)).toBeNull();
  });

  it.each([
    "../etc/passwd.tex",
    "/abs/main.tex",
    "a/../../b.tex",
    "dir\\main.tex",
    ".latexmkrc",
    "latexmkrc",
    "sub/.hidden.tex",
    "script.sh",
    "main",
    "",
  ])("rejects %s", (p) => {
    expect(checkPath(p)).not.toBeNull();
  });
});

describe("validateCompileRequest", () => {
  const files = { "main.tex": { text: "\\documentclass{article}\\begin{document}Hi\\end{document}" } };

  it("accepts a minimal request and defaults to pdflatex", () => {
    const result = validateCompileRequest({ main: "main.tex", files });
    expect(result.ok).toBe(true);
    expect(result.request?.engine).toBe("pdflatex");
  });

  it("rejects a main file that is not supplied", () => {
    expect(validateCompileRequest({ main: "cv.tex", files }).ok).toBe(false);
  });

  it("rejects unknown engines", () => {
    expect(validateCompileRequest({ main: "main.tex", engine: "bash", files }).ok).toBe(false);
  });

  it("rejects oversize payloads", () => {
    const big = { "main.tex": { text: "x".repeat(13 * 1024 * 1024) } };
    expect(validateCompileRequest({ main: "main.tex", files: big }).ok).toBe(false);
  });
});

describe("latexmkArgs", () => {
  it("always disables shell escape and rc files", () => {
    const args = latexmkArgs("main.tex", "xelatex");
    expect(args).toContain("-no-shell-escape");
    expect(args).toContain("-norc");
    expect(args).not.toContain("-shell-escape");
    expect(args[0]).toBe("-xelatex");
  });
});

describe("extractErrors", () => {
  it("pulls bounded error lines from a TeX log", () => {
    const log = "This is pdfTeX\n./main.tex:12: Undefined control sequence.\nl.12 \\foo\n\n! Emergency stop.\n";
    const errors = extractErrors(log);
    expect(errors[0]).toContain("main.tex:12: Undefined control sequence.");
    expect(errors[1]).toContain("! Emergency stop.");
  });
});
