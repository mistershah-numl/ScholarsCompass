import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { detectDocument, displayName, safeFileName } from "./detect";
import { extractDocument, looksScanned, normaliseText } from "./extract";

const fixture = (n: string) => new Uint8Array(readFileSync(join(process.cwd(), "tests/fixtures/documents", n)));
const utf8 = (s: string) => new TextEncoder().encode(s);

describe("detectDocument", () => {
  it("trusts the bytes, not the name", () => {
    expect(detectDocument(fixture("transcript.pdf"), "cv.docx")?.kind).toBe("pdf");
    expect(detectDocument(fixture("statement.docx"), "statement.docx")?.kind).toBe("docx");
    expect(detectDocument(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]), "x.pdf")).toMatchObject({ kind: "image", mime: "image/png" });
    expect(detectDocument(utf8("\\documentclass{article}"), "cv.tex")).toMatchObject({ kind: "text", mime: "application/x-tex" });
    expect(detectDocument(utf8("# Notes"), "notes.md")?.kind).toBe("text");
  });

  it("refuses unknown or disguised files", () => {
    expect(detectDocument(utf8("<svg onload=alert(1)>"), "x.svg")).toBeNull();
    expect(detectDocument(utf8("MZ\u0000binary"), "x.txt")).toBeNull();
    expect(detectDocument(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]), "x.docx")).toBeNull();
    expect(detectDocument(new Uint8Array([0xff, 0xfe, 0xfd]), "x.txt")).toBeNull();
    expect(detectDocument(new Uint8Array(), "x.pdf")).toBeNull();
  });

  it("makes safe storage names and keeps display names", () => {
    expect(safeFileName("../../etc/My CV (final).pdf", "pdf")).toBe("etc-My-CV-final.pdf");
    expect(safeFileName("", "pdf")).toBe("document.pdf");
    expect(displayName("C:\\Users\\x\\CV.pdf")).toBe("CV.pdf");
  });
});

describe("extractDocument", () => {
  it("reads a PDF text layer page by page", async () => {
    const r = await extractDocument(fixture("transcript.pdf"), "pdf");
    expect(r.pages).toBe(2);
    expect(r.text).toContain("Cumulative GPA 3.8");
    expect(r.needsOcr).toBe(false);
  });

  it("flags a scan (under 200 characters a page) for OCR", async () => {
    const r = await extractDocument(fixture("scan.pdf"), "pdf");
    expect(r.needsOcr).toBe(true);
    expect(looksScanned(["a".repeat(250), "b".repeat(250)])).toBe(false);
    expect(looksScanned(["a".repeat(250), ""])).toBe(true);
  });

  it("reads DOCX and plain text; images always need OCR", async () => {
    const d = await extractDocument(fixture("statement.docx"), "docx");
    expect(d.text).toContain("network security");
    expect((await extractDocument(utf8("Line 1\r\nLine 2  \n\n\n\n\nEnd"), "text")).text).toBe("Line 1\nLine 2\n\n\nEnd");
    expect((await extractDocument(new Uint8Array([1]), "image")).needsOcr).toBe(true);
    expect(normaliseText("a\u0000b")).toBe("ab");
  });
});
