// Scholar Compass headless fetch worker (BUILD_PROMPT §6A.1 step 4).
// Renders JavaScript-heavy pages with Chromium and returns the HTML. Every
// request the page makes (documents, scripts, XHR, redirects) is checked against
// the private-address rules before it leaves the container. Images, media and
// fonts are not loaded. No cookies or storage persist between requests.

import { timingSafeEqual } from "node:crypto";
import { lookup } from "node:dns/promises";
import { createServer } from "node:http";
import { chromium } from "playwright-core";
import { checkUrl, isBlockedAddress, validateRenderRequest } from "./lib.mjs";

const PORT = Number(process.env.PORT ?? 8080);
const SECRET = process.env.FETCH_WORKER_SECRET ?? "";
const MAX_CONCURRENT = Number(process.env.MAX_CONCURRENT ?? 2);
const MAX_HTML_BYTES = 3 * 1024 * 1024;
const USER_AGENT = "ScholarCompassBot/1.0 (+academic link checker; respects robots.txt; headless)";

if (SECRET.length < 24) {
  console.error("FETCH_WORKER_SECRET must be set (at least 24 characters). Refusing to start.");
  process.exit(1);
}

let browser = null;
let running = 0;

async function getBrowser() {
  if (browser && browser.isConnected()) return browser;
  browser = await chromium.launch({ args: ["--disable-dev-shm-usage", "--no-first-run", "--disable-extensions"] });
  return browser;
}

const hostCache = new Map();
async function hostAllowed(hostname) {
  const cached = hostCache.get(hostname);
  if (cached && cached.until > Date.now()) return cached.ok;
  let ok = false;
  try {
    const addrs = await lookup(hostname, { all: true, verbatim: true });
    ok = addrs.length > 0 && addrs.every((a) => !isBlockedAddress(a.address));
  } catch {
    ok = false;
  }
  hostCache.set(hostname, { ok, until: Date.now() + 60_000 });
  return ok;
}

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

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 16 * 1024) throw Object.assign(new Error("request body too large"), { status: 413 });
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

async function render(url, timeoutMs) {
  const b = await getBrowser();
  const context = await b.newContext({ userAgent: USER_AGENT, javaScriptEnabled: true, acceptDownloads: false, serviceWorkers: "block" });
  try {
    await context.route("**/*", async (route) => {
      const request = route.request();
      const type = request.resourceType();
      if (type === "image" || type === "media" || type === "font" || type === "websocket") return route.abort();
      const target = request.url();
      if (checkUrl(target)) return route.abort();
      if (!(await hostAllowed(new URL(target).hostname))) return route.abort();
      return route.continue();
    });
    const page = await context.newPage();
    let response;
    try {
      response = await page.goto(url, { waitUntil: "networkidle", timeout: timeoutMs });
    } catch {
      response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: timeoutMs });
    }
    const html = (await page.content()).slice(0, MAX_HTML_BYTES);
    return { finalUrl: page.url(), status: response?.status() ?? 0, html };
  } finally {
    await context.close().catch(() => {});
  }
}

const server = createServer(async (req, res) => {
  try {
    if (req.method === "GET" && req.url === "/health") return send(res, 200, { ok: true, running });
    if (req.method !== "POST" || req.url !== "/render") return send(res, 404, { error: "not found" });
    if (!authorized(req)) return send(res, 401, { error: "unauthorized" });
    if (running >= MAX_CONCURRENT) return send(res, 429, { error: "busy" });
    const input = validateRenderRequest(await readJson(req));
    if (!input.ok) return send(res, 400, { error: input.error });
    if (!(await hostAllowed(new URL(input.url).hostname))) return send(res, 403, { error: "blocked address" });
    running++;
    try {
      return send(res, 200, await render(input.url, input.timeoutMs));
    } finally {
      running--;
    }
  } catch (error) {
    const status = error?.status ?? 500;
    return send(res, status, { error: status === 500 ? "render failed" : String(error.message) });
  }
});

server.listen(PORT, () => console.log(`fetch worker listening on ${PORT}`));
for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => server.close(() => browser?.close().finally(() => process.exit(0))));
