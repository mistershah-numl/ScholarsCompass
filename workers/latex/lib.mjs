// Pure validation helpers for the LaTeX worker (unit-tested from the main repo).

export const LIMITS = {
  maxFiles: 60,
  maxTotalBytes: 12 * 1024 * 1024,
  maxPathLength: 120,
  logTailBytes: 24 * 1024,
  maxErrors: 20,
};

const ALLOWED_EXTENSIONS = new Set([
  ".tex", ".cls", ".sty", ".bib", ".bst", ".bbx", ".cbx", ".def", ".cfg", ".clo", ".txt",
  ".png", ".jpg", ".jpeg", ".pdf", ".eps", ".otf", ".ttf",
]);

const SEGMENT = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;
const FORBIDDEN_NAMES = new Set(["latexmkrc", ".latexmkrc", "texmf.cnf"]);

export const ENGINES = { pdflatex: "-pdf", xelatex: "-xelatex", lualatex: "-lualatex" };

/** Returns an error string, or null if the relative path is safe. */
export function checkPath(path) {
  if (typeof path !== "string" || path.length === 0) return "empty path";
  if (path.length > LIMITS.maxPathLength) return `path too long: ${path.slice(0, 40)}...`;
  if (path.startsWith("/") || path.includes("\\")) return `absolute or backslash path not allowed: ${path}`;
  const segments = path.split("/");
  for (const segment of segments) {
    if (!SEGMENT.test(segment) || segment === "." || segment === "..") return `invalid path segment in ${path}`;
    if (FORBIDDEN_NAMES.has(segment.toLowerCase())) return `forbidden file name: ${segment}`;
  }
  const name = segments[segments.length - 1];
  const dot = name.lastIndexOf(".");
  const ext = dot >= 0 ? name.slice(dot).toLowerCase() : "";
  if (!ALLOWED_EXTENSIONS.has(ext)) return `file type not allowed: ${name}`;
  return null;
}

/**
 * Validates a compile request body:
 *   { main: "main.tex", engine?: "pdflatex"|"xelatex"|"lualatex",
 *     files: { "<relative path>": { text: string } | { base64: string } } }
 * Returns { ok: true, request } or { ok: false, error }.
 */
export function validateCompileRequest(body) {
  if (!body || typeof body !== "object") return { ok: false, error: "body must be a JSON object" };
  const { main, files } = body;
  const engine = body.engine ?? "pdflatex";
  if (!Object.hasOwn(ENGINES, engine)) return { ok: false, error: `unsupported engine: ${String(engine)}` };
  if (!files || typeof files !== "object" || Array.isArray(files)) return { ok: false, error: "files must be an object" };

  const entries = Object.entries(files);
  if (entries.length === 0) return { ok: false, error: "no files supplied" };
  if (entries.length > LIMITS.maxFiles) return { ok: false, error: `too many files (max ${LIMITS.maxFiles})` };

  let total = 0;
  const decoded = [];
  for (const [path, value] of entries) {
    const pathError = checkPath(path);
    if (pathError) return { ok: false, error: pathError };
    let bytes;
    if (value && typeof value.text === "string") bytes = Buffer.from(value.text, "utf8");
    else if (value && typeof value.base64 === "string") bytes = Buffer.from(value.base64, "base64");
    else return { ok: false, error: `file ${path} must have a text or base64 field` };
    total += bytes.length;
    if (total > LIMITS.maxTotalBytes) return { ok: false, error: "files exceed the total size limit" };
    decoded.push({ path, bytes });
  }

  if (typeof main !== "string" || !main.endsWith(".tex")) return { ok: false, error: "main must be a .tex file" };
  if (!decoded.some((f) => f.path === main)) return { ok: false, error: `main file ${main} not found in files` };

  return { ok: true, request: { main, engine, files: decoded } };
}

/** latexmk arguments. -norc ignores any rc file; shell escape is always disabled. */
export function latexmkArgs(main, engine) {
  return [
    ENGINES[engine],
    "-norc",
    "-interaction=nonstopmode",
    "-halt-on-error",
    "-file-line-error",
    "-no-shell-escape",
    main,
  ];
}

/** Extracts bounded, actionable error lines from a TeX log. */
export function extractErrors(log) {
  const errors = [];
  const lines = log.split(/\r?\n/);
  for (let i = 0; i < lines.length && errors.length < LIMITS.maxErrors; i++) {
    const line = lines[i];
    if (line.startsWith("!") || /^[^:\s]+\.tex:\d+:/.test(line)) {
      const context = lines.slice(i + 1, i + 3).filter((l) => l.trim().length > 0);
      errors.push([line, ...context].join("\n").slice(0, 500));
    }
  }
  return errors;
}

export function tail(text, bytes = LIMITS.logTailBytes) {
  return text.length > bytes ? text.slice(text.length - bytes) : text;
}
