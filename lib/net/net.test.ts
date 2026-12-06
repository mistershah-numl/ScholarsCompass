import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { htmlTitle, htmlToText, looksLikeSoft404, textContains } from "./html";
import { isAllowedByRobots, parseRobots } from "./robots";
import { FetchBlockedError, isBlockedAddress, safeFetch } from "./safe-fetch";

describe("SSRF guard (BP §8.8)", () => {
  it("blocks private, loopback, link-local, CGNAT, metadata and mapped addresses", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "::", "fe80::1", "fc00::1", "fd12:3456::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "64:ff9b::a00:1"]) {
      expect(isBlockedAddress(ip), ip).toBe(true);
    }
  });

  it("allows public addresses", () => {
    for (const ip of ["8.8.8.8", "142.250.72.14", "2606:4700:4700::1111", "172.32.0.1"]) expect(isBlockedAddress(ip), ip).toBe(false);
  });

  it("refuses loopback hosts, literal private IPs, odd ports and other schemes before connecting", async () => {
    await expect(safeFetch("http://127.0.0.1/")).rejects.toBeInstanceOf(FetchBlockedError);
    await expect(safeFetch("http://[::1]/")).rejects.toBeInstanceOf(FetchBlockedError);
    await expect(safeFetch("http://localhost/")).rejects.toBeInstanceOf(FetchBlockedError);
    await expect(safeFetch("http://169.254.169.254/latest/meta-data/")).rejects.toBeInstanceOf(FetchBlockedError);
    await expect(safeFetch("https://example.com:8443/")).rejects.toBeInstanceOf(FetchBlockedError);
    await expect(safeFetch("ftp://example.com/")).rejects.toBeInstanceOf(FetchBlockedError);
    await expect(safeFetch("https://user:pass@example.com/")).rejects.toBeInstanceOf(FetchBlockedError);
  });

  describe("redirects and size limits (local server, guard relaxed for the test port only)", () => {
    let server: http.Server;
    let port = 0;
    beforeAll(async () => {
      server = http.createServer((req, res) => {
        if (req.url === "/loop") {
          res.writeHead(302, { location: "/loop" });
          return res.end();
        }
        if (req.url === "/to-metadata") {
          res.writeHead(302, { location: "http://169.254.169.254/latest" });
          return res.end();
        }
        if (req.url === "/big") {
          res.writeHead(200, { "content-type": "text/html" });
          return res.end("x".repeat(50_000));
        }
        if (req.url === "/hop") {
          res.writeHead(301, { location: "/final" });
          return res.end();
        }
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end("<title>Final</title><p>Bourse d&#39;études — 2027</p>");
      });
      await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
      port = (server.address() as AddressInfo).port;
    });
    afterAll(() => new Promise<void>((r) => server.close(() => r())));
    const policy = () => ({ isBlocked: (ip: string) => ip !== "127.0.0.1" && isBlockedAddress(ip), allowedPorts: [port, 80, 443] });

    it("follows redirects and reports the final URL", async () => {
      const res = await safeFetch(`http://127.0.0.1:${port}/hop`, { policy: policy() });
      expect(res.status).toBe(200);
      expect(res.finalUrl).toBe(`http://127.0.0.1:${port}/final`);
      expect(htmlToText(res.body)).toContain("Bourse d'études — 2027");
    });

    it("stops redirect loops and redirects into private ranges", async () => {
      await expect(safeFetch(`http://127.0.0.1:${port}/loop`, { policy: policy() })).rejects.toMatchObject({ reason: "redirects" });
      await expect(safeFetch(`http://127.0.0.1:${port}/to-metadata`, { policy: policy() })).rejects.toMatchObject({ reason: "address" });
    });

    it("caps the response size", async () => {
      const res = await safeFetch(`http://127.0.0.1:${port}/big`, { policy: policy(), maxBytes: 1000 });
      expect(res.truncated).toBe(true);
      expect(res.body.length).toBe(1000);
    });
  });
});

describe("robots.txt", () => {
  const rules = parseRobots(`User-agent: *\nDisallow: /private\nAllow: /private/open\nDisallow: /*.pdf$\n\nUser-agent: OtherBot\nDisallow: /`);
  it("applies longest-match with Allow winning ties", () => {
    expect(isAllowedByRobots(rules, "/admissions")).toBe(true);
    expect(isAllowedByRobots(rules, "/private/x")).toBe(false);
    expect(isAllowedByRobots(rules, "/private/open/page")).toBe(true);
    expect(isAllowedByRobots(rules, "/files/a.pdf")).toBe(false);
    expect(isAllowedByRobots(rules, "/files/a.pdf?x=1")).toBe(true);
  });
  it("uses our own group when present", () => {
    const mine = parseRobots(`User-agent: *\nAllow: /\n\nUser-agent: ScholarCompassBot\nDisallow: /`);
    expect(isAllowedByRobots(mine, "/anything")).toBe(false);
  });
});

describe("HTML text", () => {
  it("drops scripts and decodes entities", () => {
    const html = "<html><head><title>MSc &amp; PhD</title><script>alert(1)</script></head><body><h1>Admissions</h1><p>Deadline:&nbsp;15&nbsp;January&nbsp;2027</p></body></html>";
    expect(htmlTitle(html)).toBe("MSc & PhD");
    const text = htmlToText(html);
    expect(text).not.toContain("alert");
    expect(textContains(text, "deadline: 15 january 2027")).toBe(true);
  });
  it("spots soft 404s", () => {
    expect(looksLikeSoft404("Page not found", "")).toBe(true);
    expect(looksLikeSoft404("Admissions", "Apply by 15 January")).toBe(false);
  });
});
