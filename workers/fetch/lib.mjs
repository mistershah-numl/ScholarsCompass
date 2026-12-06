// Pure helpers for the headless fetch worker (unit-tested from the main repo).
import net from "node:net";

const blockV4 = new net.BlockList();
const blockV6 = new net.BlockList();
for (const [subnet, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16],
  ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
]) blockV4.addSubnet(subnet, prefix, "ipv4");
for (const [subnet, prefix] of [
  ["::", 128], ["::1", 128], ["::ffff:0:0", 96], ["64:ff9b::", 96], ["100::", 64],
  ["2001:db8::", 32], ["2002::", 16], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8],
]) blockV6.addSubnet(subnet, prefix, "ipv6");

/** Same address rules as the app's safeFetch: private, loopback, link-local, CGNAT, metadata, reserved. */
export function isBlockedAddress(ip) {
  const family = net.isIP(ip);
  if (family === 4) return blockV4.check(ip, "ipv4");
  if (family === 6) return ip.toLowerCase().startsWith("::ffff:") || blockV6.check(ip, "ipv6");
  return true;
}

/** Returns an error string, or null when the URL may be opened. */
export function checkUrl(value) {
  let u;
  try {
    u = new URL(value);
  } catch {
    return "invalid url";
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return "only http and https";
  if (u.port && u.port !== "80" && u.port !== "443") return "only standard ports";
  if (u.username || u.password) return "credentials in url";
  if (!u.hostname || u.hostname === "localhost" || u.hostname.endsWith(".localhost") || u.hostname.endsWith(".internal")) return "blocked host";
  return null;
}

/** Validates a render request body: { url, timeoutMs? }. */
export function validateRenderRequest(body) {
  if (!body || typeof body !== "object") return { ok: false, error: "body must be an object" };
  const err = checkUrl(body.url);
  if (err) return { ok: false, error: err };
  const timeoutMs = Math.min(Math.max(Number(body.timeoutMs) || 20_000, 3_000), 45_000);
  return { ok: true, url: String(body.url), timeoutMs };
}
