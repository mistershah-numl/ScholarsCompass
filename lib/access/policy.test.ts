import { describe, expect, it } from "vitest";
import { accessDecision, isFeatureEnabled, matchesAllowlist, normalizeAllowlistPattern, registrationDecision } from "./policy";

describe("allowlist patterns", () => {
  it("normalises emails, domains and wildcard domains", () => {
    expect(normalizeAllowlistPattern("  Ada@Uni.EDU ")).toBe("ada@uni.edu");
    expect(normalizeAllowlistPattern("@uni.edu")).toBe("uni.edu");
    expect(normalizeAllowlistPattern("*.ac.uk")).toBe("*.ac.uk");
    expect(normalizeAllowlistPattern("not a pattern")).toBeNull();
    expect(normalizeAllowlistPattern("localhost")).toBeNull();
  });

  it("matches exact email, exact domain and subdomains", () => {
    const list = ["ada@x.org", "uni.edu", "*.ac.uk"];
    expect(matchesAllowlist("ADA@x.org", list)).toBe(true);
    expect(matchesAllowlist("bob@x.org", list)).toBe(false);
    expect(matchesAllowlist("bob@uni.edu", list)).toBe(true);
    expect(matchesAllowlist("bob@cs.uni.edu", list)).toBe(false);
    expect(matchesAllowlist("bob@cs.ox.ac.uk", list)).toBe(true);
    expect(matchesAllowlist("bob@ac.uk", list)).toBe(true);
    expect(matchesAllowlist("bob@evilac.uk", list)).toBe(false);
    expect(matchesAllowlist("no-at-sign", list)).toBe(false);
  });
});

describe("registrationDecision", () => {
  const base = { setupComplete: true, email: "a@b.com", allowlist: ["b.com"], invite: { valid: false as const, reason: "missing" as const } };
  it("blocks everything before setup and in private mode", () => {
    expect(registrationDecision({ ...base, mode: "public", setupComplete: false })).toEqual({ ok: false, reason: "setup_incomplete" });
    expect(registrationDecision({ ...base, mode: "private", invite: { valid: true } })).toEqual({ ok: false, reason: "private" });
  });
  it("invite-only needs a valid invite", () => {
    expect(registrationDecision({ ...base, mode: "invite_only" })).toEqual({ ok: false, reason: "invite_required" });
    expect(registrationDecision({ ...base, mode: "invite_only", invite: { valid: false, reason: "expired" } })).toEqual({ ok: false, reason: "invite_invalid" });
    expect(registrationDecision({ ...base, mode: "invite_only", invite: { valid: true } })).toEqual({ ok: true, consumesInvite: true });
  });
  it("allowlist admits matches or invites", () => {
    expect(registrationDecision({ ...base, mode: "allowlist" })).toEqual({ ok: true, consumesInvite: false });
    expect(registrationDecision({ ...base, mode: "allowlist", email: "a@c.com" })).toEqual({ ok: false, reason: "not_allowlisted" });
    expect(registrationDecision({ ...base, mode: "allowlist", email: "a@c.com", invite: { valid: true } })).toEqual({ ok: true, consumesInvite: true });
  });
  it("public always admits", () => {
    expect(registrationDecision({ ...base, mode: "public", email: "x@y.z" })).toEqual({ ok: true, consumesInvite: false });
  });
});

describe("accessDecision", () => {
  const user = { mode: "public" as const, maintenance: false, role: null, status: "active" as const, email: "a@b.com", allowlist: [] };
  it("bans and suspensions apply to everyone", () => {
    expect(accessDecision({ ...user, status: "banned" })).toBe("banned");
    expect(accessDecision({ ...user, status: "suspended", role: "admin" })).toBe("suspended");
  });
  it("private and maintenance block normal users only", () => {
    expect(accessDecision({ ...user, mode: "private" })).toBe("private");
    expect(accessDecision({ ...user, maintenance: true })).toBe("maintenance");
    expect(accessDecision({ ...user, mode: "private", maintenance: true, role: "owner" })).toBe("ok");
    expect(accessDecision({ ...user, mode: "private", role: "admin" })).toBe("ok");
  });
  it("allowlist re-checks normal users; invite-only keeps existing accounts", () => {
    expect(accessDecision({ ...user, mode: "allowlist" })).toBe("not_allowlisted");
    expect(accessDecision({ ...user, mode: "allowlist", allowlist: ["b.com"] })).toBe("ok");
    expect(accessDecision({ ...user, mode: "invite_only" })).toBe("ok");
  });
});

describe("isFeatureEnabled", () => {
  it("respects on/admins/off", () => {
    expect(isFeatureEnabled({}, "coach", null)).toBe(true);
    expect(isFeatureEnabled({ coach: "admins" }, "coach", null)).toBe(false);
    expect(isFeatureEnabled({ coach: "admins" }, "coach", "admin")).toBe(true);
    expect(isFeatureEnabled({ coach: "off" }, "coach", "owner")).toBe(false);
  });
});
