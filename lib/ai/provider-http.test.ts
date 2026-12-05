import { describe, expect, it, vi } from "vitest";
import { classifyFailure, providerErrorMessage, testProviderKey } from "./provider-http";

const KEY = "sk-ant-api03-SECRETSECRETSECRET1234";
const respond = (status: number, body: unknown) =>
  vi.fn(async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));

describe("key test", () => {
  it("accepts a key the provider accepts, with the right auth header", async () => {
    const fetchMock = respond(200, { data: [] });
    expect(await testProviderKey("anthropic", KEY, fetchMock)).toEqual({ ok: true, detail: expect.any(String) });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("api.anthropic.com/v1/models");
    expect((init.headers as Record<string, string>)["x-api-key"]).toBe(KEY);
  });
  it("marks 401/403 invalid and 402 out of credit, never echoing the key", async () => {
    const r = await testProviderKey("openai", KEY, respond(401, { error: { message: `Incorrect API key provided: ${KEY}` } }));
    expect(r).toMatchObject({ ok: false, status: "invalid" });
    expect(JSON.stringify(r)).not.toContain(KEY);
    expect(await testProviderKey("groq", KEY, respond(402, {}))).toMatchObject({ ok: false, status: "quota_exceeded" });
  });
  it("distinguishes quota 429 from rate-limit 429", () => {
    expect(classifyFailure(429, "You exceeded your current quota")).toMatchObject({ status: "quota_exceeded" });
    expect(classifyFailure(429, "Too many requests")).toMatchObject({ status: "error" });
    expect(classifyFailure(500, "boom")).toMatchObject({ status: "error", message: expect.stringContaining("500") });
  });
  it("reports an empty OpenRouter balance and network failures", async () => {
    expect(await testProviderKey("openrouter", KEY, respond(200, { data: { limit_remaining: 0 } }))).toMatchObject({ status: "quota_exceeded" });
    const failing = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    expect(await testProviderKey("tavily", KEY, failing)).toMatchObject({ ok: false, status: "error" });
  });
  it("masks credentials in provider messages", () => {
    expect(providerErrorMessage(JSON.stringify({ error: "bad key gsk_abcdefghijklmnop" }), "x")).not.toContain("gsk_abcdefghijklmnop");
  });
});
