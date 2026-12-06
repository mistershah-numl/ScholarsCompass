import "server-only";
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import type { Readable } from "node:stream";
import zlib from "node:zlib";

/**
 * SSRF-guarded fetcher (BP §8.8). Every outbound page fetch for link checks and
 * discovery goes through here:
 *  - http(s) only, standard ports only;
 *  - the hostname is resolved, and EVERY address is checked against private,
 *    loopback, link-local, CGNAT, multicast and reserved ranges; the connection
 *    uses the checked address (no DNS-rebinding window);
 *  - redirects are followed manually (max 5), each hop re-checked;
 *  - hard timeout and maximum (decompressed) response size.
 */

export const USER_AGENT = "ScholarCompassBot/1.0 (+academic link checker; respects robots.txt)";

// Separate lists: a BlockList also matches IPv4 addresses against IPv4-mapped IPv6 rules.
const blockV4 = new net.BlockList();
const blockV6 = new net.BlockList();
for (const [subnet, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blockV4.addSubnet(subnet, prefix, "ipv4");
}
for (const [subnet, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["::ffff:0:0", 96], // IPv4-mapped: never needed for public sites
  ["64:ff9b::", 96], // NAT64
  ["100::", 64],
  ["2001:db8::", 32],
  ["2002::", 16], // 6to4
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const) {
  blockV6.addSubnet(subnet, prefix, "ipv6");
}

export function isBlockedAddress(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) return blockV4.check(ip, "ipv4");
  if (family === 6) {
    if (/^::ffff:/i.test(ip)) return true;
    return blockV6.check(ip, "ipv6");
  }
  return true;
}

export class FetchBlockedError extends Error {
  constructor(
    readonly reason: "scheme" | "port" | "address" | "redirects" | "credentials",
    message: string,
  ) {
    super(message);
    this.name = "FetchBlockedError";
  }
}

export type SafeResponse = {
  status: number;
  url: string;
  finalUrl: string;
  redirects: string[];
  contentType: string;
  headers: Record<string, string | string[] | undefined>;
  body: string;
  truncated: boolean;
};

export type SafeFetchOptions = {
  method?: "GET" | "HEAD";
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  accept?: string;
  /** Test hooks only. */
  policy?: { isBlocked?: (ip: string) => boolean; allowedPorts?: number[] };
};

type Policy = { isBlocked: (ip: string) => boolean; allowedPorts: number[] };

function guardedLookup(policy: Policy) {
  return (
    hostname: string,
    options: { all?: boolean; family?: number | string },
    callback: (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void,
  ) => {
    dnsLookup(hostname, { all: true, verbatim: true }, (err, addresses) => {
      if (err) return callback(err, "", 0);
      const list = addresses as LookupAddress[];
      if (!list.length || list.some((a) => policy.isBlocked(a.address))) {
        const e = new FetchBlockedError("address", "The address of this site is not allowed.") as unknown as NodeJS.ErrnoException;
        return callback(e, "", 0);
      }
      if (options.all) return callback(null, list);
      callback(null, list[0].address, list[0].family);
    });
  };
}

function checkUrl(url: URL, policy: Policy) {
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new FetchBlockedError("scheme", "Only http and https links can be checked.");
  if (url.username || url.password) throw new FetchBlockedError("credentials", "Links with embedded credentials are not allowed.");
  const port = url.port ? Number(url.port) : url.protocol === "https:" ? 443 : 80;
  if (!policy.allowedPorts.includes(port)) throw new FetchBlockedError("port", "Only standard web ports are allowed.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host) && policy.isBlocked(host)) throw new FetchBlockedError("address", "The address of this site is not allowed.");
  if (/^(localhost|.*\.localhost|.*\.local|.*\.internal)$/i.test(host)) throw new FetchBlockedError("address", "The address of this site is not allowed.");
}

function charsetOf(contentType: string): string {
  const m = /charset=["']?([\w-]+)/i.exec(contentType);
  const cs = (m?.[1] ?? "utf-8").toLowerCase();
  try {
    new TextDecoder(cs);
    return cs;
  } catch {
    return "utf-8";
  }
}

function requestOnce(url: URL, opts: Required<Omit<SafeFetchOptions, "policy">>, policy: Policy, deadline: number) {
  return new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer; truncated: boolean }>((resolve, reject) => {
    const lib = url.protocol === "https:" ? https : http;
    const remaining = deadline - Date.now();
    if (remaining <= 0) return reject(new Error("timeout"));
    const req = lib.request(
      url,
      {
        method: opts.method,
        lookup: guardedLookup(policy) as unknown as typeof dnsLookup,
        headers: {
          "user-agent": USER_AGENT,
          accept: opts.accept,
          "accept-encoding": "gzip, deflate, br",
          "accept-language": "en,fr;q=0.8,*;q=0.5",
        },
        timeout: remaining,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (opts.method === "HEAD" || (status >= 300 && status < 400)) {
          res.resume();
          return resolve({ status, headers: res.headers, body: Buffer.alloc(0), truncated: false });
        }
        let stream: Readable = res;
        const enc = String(res.headers["content-encoding"] ?? "").toLowerCase();
        if (enc === "gzip" || enc === "x-gzip") stream = res.pipe(zlib.createGunzip());
        else if (enc === "deflate") stream = res.pipe(zlib.createInflate());
        else if (enc === "br") stream = res.pipe(zlib.createBrotliDecompress());
        const chunks: Buffer[] = [];
        let size = 0;
        let truncated = false;
        stream.on("data", (chunk: Buffer) => {
          if (truncated) return;
          size += chunk.length;
          if (size > opts.maxBytes) {
            truncated = true;
            chunks.push(chunk.subarray(0, chunk.length - (size - opts.maxBytes)));
            res.destroy();
            resolve({ status, headers: res.headers, body: Buffer.concat(chunks), truncated });
            return;
          }
          chunks.push(chunk);
        });
        stream.on("end", () => resolve({ status, headers: res.headers, body: Buffer.concat(chunks), truncated }));
        stream.on("error", (e) => (truncated ? undefined : reject(e)));
      },
    );
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    req.end();
  });
}

export async function safeFetch(input: string, options: SafeFetchOptions = {}): Promise<SafeResponse> {
  const opts = {
    method: options.method ?? "GET",
    timeoutMs: options.timeoutMs ?? 15_000,
    maxBytes: options.maxBytes ?? 2 * 1024 * 1024,
    maxRedirects: options.maxRedirects ?? 5,
    accept: options.accept ?? "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5",
  };
  const policy: Policy = { isBlocked: options.policy?.isBlocked ?? isBlockedAddress, allowedPorts: options.policy?.allowedPorts ?? [80, 443] };
  const deadline = Date.now() + opts.timeoutMs;
  let url = new URL(input);
  const redirects: string[] = [];
  for (let hop = 0; ; hop++) {
    checkUrl(url, policy);
    const res = await requestOnce(url, opts, policy, deadline);
    const location = res.headers.location;
    if (res.status >= 300 && res.status < 400 && location) {
      if (hop >= opts.maxRedirects) throw new FetchBlockedError("redirects", "The link redirects too many times.");
      url = new URL(location, url);
      redirects.push(url.toString());
      continue;
    }
    const contentType = String(res.headers["content-type"] ?? "");
    return {
      status: res.status,
      url: input,
      finalUrl: url.toString(),
      redirects,
      contentType,
      headers: res.headers,
      body: new TextDecoder(charsetOf(contentType)).decode(res.body),
      truncated: res.truncated,
    };
  }
}
