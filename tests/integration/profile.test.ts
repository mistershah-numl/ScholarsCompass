/**
 * Phase 3: onboarding persistence, email change, export and account deletion.
 */
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { aiUsage, apiKeys, auditEvents, profiles, users } from "@/lib/db/schema";
import { hasTestDb, resetDatabase } from "@/tests/helpers/db";
import { registerUser } from "@/lib/auth/service";
import { createKey } from "@/lib/ai/keys";
import { recordAudit } from "@/lib/audit";
import { AccountActionError, confirmEmailChange, createEmailChangeToken, deleteUserAccount, exportUserData } from "@/lib/account";
import { aboutPatch, getProfile, goalsPatch, saveOnboardingStep, saveProfile } from "@/lib/profile";
import { aboutSchema, goalsSchema } from "@/lib/profile/schemas";

const PASSWORD = "correct horse battery staple";

describe.skipIf(!hasTestDb)("phase 3: profile and account", () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it("onboarding steps persist and only move forward", async () => {
    const { id } = await registerUser({ email: "o@example.com", name: "Onboard Me", password: PASSWORD, consumeInvite: false });
    expect((await getProfile(id)).onboardingStep).toBe(1);

    const about = aboutSchema.parse({ preferredName: "Oni", citizenships: ["PK"], residenceCountry: "CA", city: "Chicoutimi", timezone: "America/Toronto", languages: [{ language: "Urdu", level: "native" }], dateOfBirth: "" });
    await saveOnboardingStep(id, 1, aboutPatch(about));
    let p = await getProfile(id);
    expect(p.onboardingStep).toBe(2);
    expect(p.citizenships).toEqual(["PK"]);
    expect(p.languages).toEqual([{ language: "Urdu", level: "native" }]);

    const goals = goalsSchema.parse({
      degreeTypes: ["research_masters", "phd"],
      topics: ["IoT security", "blockchain"],
      targetCountries: ["CA", "FR"],
      preferredPlaces: ["Québec"],
      intakes: ["Fall 2027"],
      fundingRequirement: "full_only",
      budgetAmount: "12000",
      budgetCurrency: "CAD",
      studyLanguages: ["English", "French"],
      thesisPreference: "thesis",
    });
    await saveOnboardingStep(id, 3, goalsPatch(goals));
    p = await getProfile(id);
    expect(p.onboardingStep).toBe(4);
    expect(p.budgetAmount).toBe(12000);

    // Going back to step 1 and saving again never moves the wizard backwards.
    await saveOnboardingStep(id, 1, aboutPatch({ ...about, city: "Montréal" }));
    p = await getProfile(id);
    expect(p.onboardingStep).toBe(4);
    expect(p.city).toBe("Montréal");
    expect(p.onboardedAt).toBeNull();

    await saveOnboardingStep(id, 4, { skills: [{ name: "Python", level: "expert" }] });
    p = await getProfile(id);
    expect(p.onboardingStep).toBe(5);
    expect(p.onboardedAt).toBeInstanceOf(Date);
    const first = p.onboardedAt!;
    await saveOnboardingStep(id, 4, { skills: [] });
    expect((await getProfile(id)).onboardedAt?.getTime()).toBe(first.getTime());
  });

  it("profile edits are scoped to their owner", async () => {
    const a = await registerUser({ email: "a@example.com", name: "A", password: PASSWORD, consumeInvite: false });
    const b = await registerUser({ email: "b@example.com", name: "B", password: PASSWORD, consumeInvite: false });
    await saveProfile(a.id, { city: "A-town" });
    await saveProfile(b.id, { city: "B-town" });
    expect((await getProfile(a.id)).city).toBe("A-town");
    expect((await getProfile(b.id)).city).toBe("B-town");
  });

  it("email change links are single-use, expire, and respect uniqueness", async () => {
    const u = await registerUser({ email: "old@example.com", name: "U", password: PASSWORD, consumeInvite: false });
    const token = await createEmailChangeToken(u.id, "new@example.com");
    const result = await confirmEmailChange(token);
    expect(result).toMatchObject({ oldEmail: "old@example.com", newEmail: "new@example.com" });
    expect((await db.select({ email: users.email }).from(users).where(eq(users.id, u.id)))[0].email).toBe("new@example.com");
    await expect(confirmEmailChange(token)).rejects.toBeInstanceOf(AccountActionError);

    const expired = await createEmailChangeToken(u.id, "later@example.com", Date.now() - 2 * 60 * 60 * 1000);
    await expect(confirmEmailChange(expired)).rejects.toBeInstanceOf(AccountActionError);

    await registerUser({ email: "taken@example.com", name: "T", password: PASSWORD, consumeInvite: false });
    const clash = await createEmailChangeToken(u.id, "taken@example.com");
    await expect(confirmEmailChange(clash)).rejects.toBeInstanceOf(AccountActionError);

    // A newer request invalidates the older link.
    const t1 = await createEmailChangeToken(u.id, "one@example.com");
    await createEmailChangeToken(u.id, "two@example.com");
    await expect(confirmEmailChange(t1)).rejects.toBeInstanceOf(AccountActionError);
  });

  it("export contains the user's data and never secrets", async () => {
    const u = await registerUser({ email: "exp@example.com", name: "Exporter", password: PASSWORD, consumeInvite: false });
    await saveProfile(u.id, { topics: ["networks"] });
    const secret = "sk-ant-api03-EXPORTSECRETVALUE1234567890";
    await createKey({ owner: { type: "user", userId: u.id }, provider: "anthropic", label: "Mine", secret, createdBy: u.id });
    const data = await exportUserData(u.id);
    const text = JSON.stringify(data);
    expect(data.profile?.topics).toEqual(["networks"]);
    expect(data.apiKeys).toHaveLength(1);
    expect(text).not.toContain(secret);
    expect(text).not.toContain("ciphertext");
    expect(text).not.toContain("passwordHash");
    expect(text).not.toContain("$argon2");
  });

  it("deleting an account removes owned rows, anonymises usage and keeps the audit trail", async () => {
    const u = await registerUser({ email: "bye@example.com", name: "Bye", password: PASSWORD, consumeInvite: false });
    const other = await registerUser({ email: "stay@example.com", name: "Stay", password: PASSWORD, consumeInvite: false });
    await saveProfile(u.id, { city: "Gone" });
    await saveProfile(other.id, { city: "Here" });
    const key = await createKey({ owner: { type: "user", userId: u.id }, provider: "openai", label: "K", secret: "sk-proj-DELETEMEPLEASE1234567890", createdBy: u.id });
    const requestId = randomUUID();
    await db.insert(aiUsage).values({ requestId, userId: u.id, feature: "coach", provider: "openai", model: "m", keySource: "user", keyId: key.id, tokensIn: 1, tokensOut: 1, estCostUsd: 0, latencyMs: 1, status: "ok" });
    await recordAudit({ actor: { id: u.id, email: "bye@example.com" }, action: "account.deleted", targetType: "user", targetId: u.id });

    await deleteUserAccount(u.id);

    expect(await db.select().from(users).where(eq(users.id, u.id))).toHaveLength(0);
    expect(await db.select().from(profiles).where(eq(profiles.userId, u.id))).toHaveLength(0);
    expect(await db.select().from(apiKeys).where(eq(apiKeys.id, key.id))).toHaveLength(0);
    const [usage] = await db.select().from(aiUsage).where(eq(aiUsage.requestId, requestId));
    expect(usage.userId).toBeNull();
    expect(await db.select().from(auditEvents).where(eq(auditEvents.targetId, u.id))).toHaveLength(1);
    expect((await getProfile(other.id)).city).toBe("Here");
  });
});
