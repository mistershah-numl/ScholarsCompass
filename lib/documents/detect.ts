import { detectImageType } from "@/lib/uploads/image";
import type { DocKind } from "./constants";

/**
 * File type from the bytes, never from the browser (SPEC §J.1, BP §8.7). Text
 * types have no magic number, so they must be valid UTF-8 without NUL bytes and
 * carry a .txt, .md or .tex name.
 */
export type Detected = { kind: DocKind; mime: string; ext: string };

const startsWith = (b: Uint8Array, sig: number[]) => sig.every((x, i) => b[i] === x);

function containsAscii(b: Uint8Array, text: string, limit = b.length): boolean {
  const needle = Array.from(text, (c) => c.charCodeAt(0));
  const end = Math.min(limit, b.length) - needle.length;
  outer: for (let i = 0; i <= end; i++) {
    for (let j = 0; j < needle.length; j++) if (b[i + j] !== needle[j]) continue outer;
    return true;
  }
  return false;
}

export function extensionOf(name: string): string {
  const m = name.toLowerCase().match(/\.([a-z0-9]{1,5})$/);
  return m ? m[1] : "";
}

export function detectDocument(bytes: Uint8Array, filename: string): Detected | null {
  if (bytes.length === 0) return null;
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return { kind: "pdf", mime: "application/pdf", ext: "pdf" };
  // DOCX is a ZIP whose parts include word/document.xml (named in the local headers and central directory).
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) && containsAscii(bytes, "word/")) {
    return { kind: "docx", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ext: "docx" };
  }
  const image = detectImageType(bytes);
  if (image) return { kind: "image", mime: image, ext: image === "image/jpeg" ? "jpg" : image.split("/")[1] };
  const ext = extensionOf(filename);
  if (["txt", "md", "tex"].includes(ext)) {
    if (bytes.includes(0)) return null;
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      return null;
    }
    return { kind: "text", mime: ext === "md" ? "text/markdown" : ext === "tex" ? "application/x-tex" : "text/plain", ext };
  }
  return null;
}

/** A storage-safe file name that keeps the user's name readable. */
export function safeFileName(name: string, ext: string): string {
  const base = name
    .replace(/\.[a-z0-9]{1,5}$/i, "")
    .normalize("NFKD")
    .replace(/[^\w.-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "")
    .slice(0, 80);
  return `${base || "document"}.${ext}`;
}

/** The display name: the user's name, trimmed, with no path. */
export function displayName(name: string): string {
  return (name.split(/[\\/]/).pop() ?? "document").trim().slice(0, 200) || "document";
}
