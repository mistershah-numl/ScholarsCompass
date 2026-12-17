import { unzipSync } from "fflate";
import { LATEX_UPLOAD_MAX_BYTES, LATEX_UPLOAD_MAX_FILES } from "@/lib/cv/constants";
import { formatMb, uploadCapBytes } from "@/lib/uploads/platform";

/**
 * LaTeX project files (SPEC §L.2). The same path rules as the compile worker
 * (workers/latex/lib.mjs): relative paths, safe segments, allowed extensions only,
 * no latexmkrc or texmf.cnf.
 */

const TEXT_EXT = new Set([".tex", ".cls", ".sty", ".bib", ".bst", ".bbx", ".cbx", ".def", ".cfg", ".clo", ".txt"]);
const BINARY_EXT = new Set([".png", ".jpg", ".jpeg", ".pdf", ".eps", ".otf", ".ttf"]);
const SEGMENT = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;
const FORBIDDEN = new Set(["latexmkrc", ".latexmkrc", "texmf.cnf"]);

export class LatexFilesError extends Error {}

export function extOf(path: string): string {
  const name = path.split("/").pop() ?? "";
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot).toLowerCase() : "";
}

export function isTextFile(path: string): boolean {
  return TEXT_EXT.has(extOf(path));
}

/** null when the relative path is safe, else the reason. */
export function checkLatexPath(path: string): string | null {
  if (!path || path.length > 120) return "path empty or too long";
  if (path.startsWith("/") || path.includes("\\")) return `absolute or backslash path: ${path}`;
  for (const seg of path.split("/")) {
    if (!SEGMENT.test(seg) || seg === "." || seg === "..") return `invalid path: ${path}`;
    if (FORBIDDEN.has(seg.toLowerCase())) return `forbidden file: ${seg}`;
  }
  const ext = extOf(path);
  if (!TEXT_EXT.has(ext) && !BINARY_EXT.has(ext)) return `file type not allowed: ${path}`;
  return null;
}

export type ImportedFile = { path: string; bytes: Uint8Array; text: string | null };

/** The main file: `main.tex` if it is a document, else the only .tex with \documentclass and \begin{document}. */
export function detectMain(files: { path: string; text: string | null }[]): { main: string | null; candidates: string[] } {
  const candidates = files.filter((f) => f.path.endsWith(".tex") && f.text && /\\documentclass/.test(f.text) && /\\begin\{document\}/.test(f.text)).map((f) => f.path);
  const preferred = candidates.find((p) => p === "main.tex") ?? (candidates.length === 1 ? candidates[0] : null);
  return { main: preferred, candidates };
}

function decodeText(path: string, bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new LatexFilesError(`${path} is not UTF-8 text.`);
  }
}

/** A single .tex file or a .zip of a LaTeX project (≤ 10 MB, ≤ 100 files). */
export function importLatex(filename: string, bytes: Uint8Array): ImportedFile[] {
  const cap = uploadCapBytes(LATEX_UPLOAD_MAX_BYTES);
  if (bytes.byteLength > cap) throw new LatexFilesError(`The upload is larger than ${formatMb(cap)}.`);
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
  if (!isZip) {
    if (!filename.toLowerCase().endsWith(".tex")) throw new LatexFilesError("Upload a .tex file or a .zip of your LaTeX project.");
    return [{ path: "main.tex", bytes, text: decodeText("main.tex", bytes) }];
  }
  let entries: Record<string, Uint8Array>;
  let total = 0;
  try {
    entries = unzipSync(bytes, {
      filter: (f) => {
        total += f.originalSize;
        if (total > LATEX_UPLOAD_MAX_BYTES * 3) throw new LatexFilesError("The zip expands to more than 30 MB.");
        return !f.name.endsWith("/") && !f.name.split("/").includes("__MACOSX") && !f.name.split("/").pop()!.startsWith(".");
      },
    });
  } catch (error) {
    if (error instanceof LatexFilesError) throw error;
    throw new LatexFilesError("The zip could not be opened.");
  }
  let names = Object.keys(entries);
  // A zip of a folder: strip the common top-level directory.
  const tops = new Set(names.map((n) => n.split("/")[0]));
  if (tops.size === 1 && names.every((n) => n.includes("/"))) {
    const top = [...tops][0];
    entries = Object.fromEntries(Object.entries(entries).map(([k, v]) => [k.slice(top.length + 1), v]));
    names = Object.keys(entries);
  }
  if (names.length > LATEX_UPLOAD_MAX_FILES) throw new LatexFilesError(`The zip has more than ${LATEX_UPLOAD_MAX_FILES} files.`);
  const out: ImportedFile[] = [];
  for (const path of names) {
    if (extOf(path) === ".log" || extOf(path) === ".aux" || extOf(path) === ".out" || extOf(path) === ".synctex.gz") continue;
    const problem = checkLatexPath(path);
    if (problem) throw new LatexFilesError(`Not allowed in a LaTeX upload: ${problem}`);
    const b = entries[path];
    out.push({ path, bytes: b, text: isTextFile(path) ? decodeText(path, b) : null });
  }
  if (!out.some((f) => f.path.endsWith(".tex"))) throw new LatexFilesError("The zip has no .tex file.");
  return out;
}
