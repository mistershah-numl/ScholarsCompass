import { describe, expect, it } from "vitest";
import { canAdminister } from "./user-policy";

const owner = { id: "o", role: "owner" as const };
const admin = { id: "a", role: "admin" as const };
const admin2 = { id: "a2", role: "admin" as const };
const user = { id: "u", role: null };

describe("canAdminister", () => {
  it("nobody acts on the owner or themselves", () => {
    expect(canAdminister(admin, owner, "suspend").ok).toBe(false);
    expect(canAdminister(owner, owner, "suspend").ok).toBe(false);
    expect(canAdminister(admin, admin, "revoke_sessions").ok).toBe(false);
  });
  it("normal users cannot administer", () => {
    expect(canAdminister(user, { id: "x", role: null }, "suspend").ok).toBe(false);
  });
  it("admins manage normal users but not other admins or roles", () => {
    expect(canAdminister(admin, user, "ban").ok).toBe(true);
    expect(canAdminister(admin, admin2, "suspend").ok).toBe(false);
    expect(canAdminister(admin, user, "make_admin").ok).toBe(false);
  });
  it("the owner manages admins and roles", () => {
    expect(canAdminister(owner, admin, "suspend").ok).toBe(true);
    expect(canAdminister(owner, user, "make_admin").ok).toBe(true);
    expect(canAdminister(owner, admin, "make_admin").ok).toBe(false);
    expect(canAdminister(owner, admin, "remove_admin").ok).toBe(true);
    expect(canAdminister(owner, user, "remove_admin").ok).toBe(false);
  });
  it("key reveal and key management follow the same hierarchy", () => {
    expect(canAdminister(admin, user, "view_key").ok).toBe(true);
    expect(canAdminister(admin, admin2, "view_key").ok).toBe(false);
    expect(canAdminister(admin, owner, "view_key").ok).toBe(false);
    expect(canAdminister(owner, admin, "view_key").ok).toBe(true);
    expect(canAdminister(admin, admin, "manage_keys").ok).toBe(false);
    expect(canAdminister(user, { id: "x", role: null }, "view_key").ok).toBe(false);
  });
});
