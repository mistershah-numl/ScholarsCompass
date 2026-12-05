// Scholar Compass LaTeX compile worker (BUILD_PROMPT §8.9).
// Dependency-free Node HTTP server. Runs inside a TeX Live container with a
// read-only root filesystem, a tmpfs /tmp, no outbound network, and CPU/memory
// limits set by the orchestrator. Only the app can call it (shared secret).

import { spawn } from "node:child_process";
import { timingSafeEqual } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { extractErrors, latexmkArgs, tail, validateCompileRequest } from "./lib.mjs";

const PORT = Number(process.env.PORT ?? 8080);
const SECRET = process.env.LATEX_WORKER_SECRET ?? "";
const TIMEOUT_MS = Number(process.env.COMPILE_TIMEOUT_MS ?? 60_000);
const MAX_CONCURRENT = Number(process.env.MAX_CONCURRENT ?? 2);
const MAX_BODY_BYTES = 20 * 1024 * 1024;

if (SECRET.length < 24) {
  console.error("LATEX_WORKER_SECRET must be set (at least 24 characters). Refusing to start.");
  process.exit(1);
}

let running = 0;

function send(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, { "content-type": "application/json", "content-length": Buffer.byteLength(body) });
  res.end(body);
}

function authorized(req) {
  const given = Buffer.from(String(req.headers["x-worker-secret"] ?? ""));
  const expected = Buffer.from(SECRET);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error("request body too large"), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function runLatexmk(cwd, main, engine) {
  return new Promise((resolve) => {
    // Minimal environment: the worker secret is NOT passed to TeX.
    const env = {
      PATH: process.env.PATH,
      HOME: cwd,
      TEXMFVAR: join(cwd, ".texmf-var"),
      TEXMFCONFIG: join(cwd, ".texmf-config"),
      openin_any: "p",
      openout_any: "p",
      shell_escape: "f",
    };
    const child = spawn("latexmk", latexmkArgs(main, engine), { cwd, env, detached: true });
    let output = "";
    const collect = (chunk) => {
      output = tail(output + chunk.toString("utf8"), 256 * 1024);
    };
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        child.kill("SIGKILL");
      }
    }, TIMEOUT_MS);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, timedOut, output });
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ code: -1, timedOut: false, output: `failed to start latexmk: ${error.message}` });
    });
  });
}

async function compile(request) {
  const dir = await mkdtemp(join(tmpdir(), "compile-"));
  try {
    for (const file of request.files) {
      const target = join(dir, file.path);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, file.bytes);
    }
    const started = Date.now();
    const result = await runLatexmk(dir, request.main, request.engine);
    const durationMs = Date.now() - started;
    const logPath = join(dir, request.main.replace(/\.tex$/, ".log"));
    const log = await readFile(logPath, "utf8").catch(() => result.output);
    if (result.timedOut) {
      return { ok: false, error: `Compilation exceeded ${Math.round(TIMEOUT_MS / 1000)} s and was stopped.`, errors: extractErrors(log), log: tail(log), durationMs };
    }
    const pdf = await readFile(join(dir, request.main.replace(/\.tex$/, ".pdf"))).catch(() => null);
    if (result.code !== 0 || !pdf) {
      const errors = extractErrors(log);
      return { ok: false, error: errors[0]?.split("\n")[0] ?? "LaTeX compilation failed.", errors, log: tail(log), durationMs };
    }
    return { ok: true, pdfBase64: pdf.toString("base64"), log: tail(log), durationMs };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const server = createServer(async (req, res) => {
  try {
    if (req.method === "GET" && req.url === "/health") {
      return send(res, 200, { ok: true, running, maxConcurrent: MAX_CONCURRENT });
    }
    if (req.method === "POST" && req.url === "/compile") {
      if (!authorized(req)) return send(res, 401, { ok: false, error: "unauthorized" });
      if (running >= MAX_CONCURRENT) return send(res, 429, { ok: false, error: "worker busy, retry shortly" });
      let body;
      try {
        body = JSON.parse((await readBody(req)).toString("utf8"));
      } catch (error) {
        return send(res, error.status ?? 400, { ok: false, error: error.status ? error.message : "invalid JSON" });
      }
      const validated = validateCompileRequest(body);
      if (!validated.ok) return send(res, 400, validated);
      running++;
      try {
        const result = await compile(validated.request);
        return send(res, result.ok ? 200 : 422, result);
      } finally {
        running--;
      }
    }
    return send(res, 404, { ok: false, error: "not found" });
  } catch (error) {
    console.error("worker error:", error instanceof Error ? error.message : error);
    if (!res.headersSent) send(res, 500, { ok: false, error: "internal worker error" });
  }
});

server.listen(PORT, () => console.log(`latex worker listening on :${PORT}`));
