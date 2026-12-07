import "server-only";
import mammoth from "mammoth";
import { extractText } from "unpdf";
import { SCAN_CHARS_PER_PAGE, type DocKind } from "./constants";

/**
 * Text extraction (SPEC §J.2): the PDF text layer, DOCX body text, plain text as
 * is. A PDF whose layer averages under 200 characters a page is a scan and goes
 * to OCR; images always do.
 */
export type Extraction = { text: string; pages: number; needsOcr: boolean };

export function looksScanned(pages: string[]): boolean {
  if (!pages.length) return true;
  const chars = pages.reduce((n, p) => n + p.replace(/\s+/g, "").length, 0);
  return chars / pages.length < SCAN_CHARS_PER_PAGE;
}

export function normaliseText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{4,}/g, "\n\n\n")
    .replace(/\u0000/g, "")
    .trim();
}

export async function extractDocument(bytes: Uint8Array, kind: DocKind): Promise<Extraction> {
  if (kind === "image") return { text: "", pages: 1, needsOcr: true };
  if (kind === "text") return { text: normaliseText(new TextDecoder("utf-8").decode(bytes)), pages: 1, needsOcr: false };
  if (kind === "docx") {
    const r = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
    return { text: normaliseText(r.value), pages: 1, needsOcr: false };
  }
  // unpdf may transfer the buffer to its worker: give it a copy.
  const { totalPages, text } = await extractText(new Uint8Array(bytes), { mergePages: false });
  const pages = text.map(normaliseText);
  return { text: pages.join("\n\n\f\n\n").trim(), pages: totalPages, needsOcr: looksScanned(pages) };
}
