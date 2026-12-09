import { describe, expect, it } from "vitest";
import { canAdminister } from "@/lib/admin/user-policy";
import { isWrite, signViewAs, verifyViewAs } from "./view-as";

const SECRET = "x".repeat(48);
const ID = "11111111-2222-3333-4444-555555555555";

describe("view-as cookie", () => {
  it("round-trips and keeps the mode", async () => {
    expect(await verifyViewAs(await signViewAs(ID, "ro", SECRET), SECRET)).toEqual({ id: ID, mode: "ro" });
    expect(await verifyViewAs(await signViewAs(ID, "rw", SECRET), SECRET)).toEqual({ id: ID, mode: "rw" });
  });

  it("refuses a cookie whose mode or id was changed, or signed with another secret", async () => {
    const ro = await signViewAs(ID, "ro", SECRET);
    expect(await verifyViewAs(ro.replace(".ro.", ".rw."), SECRET)).toBeNull();
    expect(await verifyViewAs(ro.replace("1111", "9999"), SECRET)).toBeNull();
    expect(await verifyViewAs(ro, "y".repeat(48))).toBeNull();
    expect(await verifyViewAs("garbage", SECRET)).toBeNull();
    expect(await verifyViewAs(undefined, SECRET)).toBeNull();
  });

  it("treats every non-read method as a write", () => {
    for (const m of ["GET", "HEAD", "OPTIONS", "get"]) expect(isWrite(m)).toBe(false);
    for (const m of ["POST", "PUT", "PATCH", "DELETE"]) expect(isWrite(m)).toBe(true);
  });

  it("only lets admins view as regular users; never the owner, never themselves", () => {
    const admin = { id: "a", role: "admin" as const };
    expect(canAdminister(admin, { id: "u", role: null }, "impersonate").ok).toBe(true);
    expect(canAdminister(admin, { id: "o", role: "owner" }, "impersonate").ok).toBe(false);
    expect(canAdminister(admin, { id: "a", role: "admin" }, "impersonate").ok).toBe(false);
    expect(canAdminister({ id: "u", role: null }, { id: "v", role: null }, "impersonate").ok).toBe(false);
  });
});
