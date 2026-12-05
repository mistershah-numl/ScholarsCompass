import { expect, test, type Page } from "@playwright/test";
import { currentStep, generateTotpCode } from "../lib/auth/totp";

/**
 * Phase 1 exit check: fresh DB → wizard → owner login with 2FA;
 * switching to Private blocks a normal user.
 */
const OWNER = { name: "Olive Owner", email: "owner@e2e.test", password: "amber lantern quietly 42" };
const USER = { name: "Uma User", email: "user@e2e.test", password: "velvet harbor morning 77" };

let totpSecret = "";
let lastStep = -1;
/**
 * A code for a 30 s step newer than the last one used (the server rejects replays).
 * Uses the next step when the server's ±1 drift window allows it, else waits.
 */
async function nextCode(): Promise<string> {
  for (;;) {
    const step = Math.max(currentStep(), lastStep + 1);
    if (step <= currentStep() + 1) {
      lastStep = step;
      return generateTotpCode(totpSecret, step * 30_000 + 1_000);
    }
    await new Promise((r) => setTimeout(r, 1_000));
  }
}

async function login(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test.describe.configure({ mode: "serial" });

test("setup wizard creates the owner with 2FA and locks itself", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/setup/);

  await page.getByLabel("Setup token").fill("wrong-token-value");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await page.getByLabel("Setup token").fill(process.env.E2E_SETUP_TOKEN!);
  await page.getByRole("button", { name: "Continue" }).click();

  await page.getByLabel("Your name").fill(OWNER.name);
  await page.getByLabel("Email").fill(OWNER.email);
  await page.getByLabel("Password").fill(OWNER.password);
  await page.getByRole("button", { name: "Create owner account" }).click();

  const secretEl = page.getByTestId("totp-secret");
  await expect(secretEl).toBeVisible();
  totpSecret = (await secretEl.innerText()).replace(/\s+/g, "");
  await page.getByLabel("6-digit code").fill(await nextCode());
  await page.getByRole("button", { name: "Turn on two-factor authentication" }).click();
  await expect(page.getByTestId("recovery-codes").locator("li")).toHaveCount(10);
  await page.getByRole("checkbox", { name: "I have saved my recovery codes" }).click();
  await page.getByRole("button", { name: "Continue" }).click();

  await page.getByLabel("Platform name").fill("E2E Compass");
  await page.getByRole("button", { name: "Save and continue" }).click();

  await page.getByRole("radio", { name: /^Public/ }).check();
  await page.getByRole("button", { name: "Save and continue" }).click();

  // AI steps: keys can be added later, so skip; keep the default policy and model.
  await expect(page.getByRole("heading", { name: "AI provider keys" })).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Skip for now" }).click();
  await expect(page.getByRole("heading", { name: "Key policy" })).toBeVisible({ timeout: 60_000 });
  await page.getByRole("radio", { name: /^Hybrid/ }).check();
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page.getByRole("heading", { name: "Default model" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByLabel("Model ID")).toHaveValue("claude-opus-5-5");
  await page.getByRole("button", { name: "Save and continue" }).click();

  await page.getByRole("button", { name: "Finish setup" }).click();
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 60_000 });

  // The wizard is locked once setup is complete.
  const res = await page.goto("/setup");
  expect(res?.status()).toBe(404);
});

test("owner signs in with password and TOTP", async ({ page }) => {
  await login(page, OWNER.email, OWNER.password);
  await expect(page).toHaveURL(/\/login\/two-factor/);
  await page.getByLabel("Authentication code").fill("000000");
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await page.getByLabel("Authentication code").fill(await nextCode());
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 60_000 });
  await expect(page.getByRole("link", { name: "Admin" })).toBeVisible();

  // Every admin page renders for the owner (Phase 2 admin console).
  for (const [path, heading] of [
    ["/dashboard/admin", "Overview"],
    ["/dashboard/admin/audit", "Audit log"],
    ["/dashboard/admin/ai/keys", "Platform keys"],
    ["/dashboard/admin/ai/policy", "Policy & limits"],
    ["/dashboard/admin/ai/models", "Models"],
    ["/dashboard/admin/ai/prices", "Prices"],
    ["/dashboard/admin/ai/usage", "Usage"],
    ["/dashboard/settings/api-keys", "API keys"],
    ["/dashboard/notifications", "Notifications"],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: heading, exact: true })).toBeVisible({ timeout: 60_000 });
  }
  // The audit log records setup, and the seeded price list is present.
  await page.goto("/dashboard/admin/audit");
  await expect(page.getByText("setup.completed")).toBeVisible();
  await page.goto("/dashboard/admin/ai/prices");
  await expect(page.getByText("claude-opus-5-5")).toBeVisible();
});

test("switching to Private blocks a normal user", async ({ browser }) => {
  // A normal user registers while the instance is public.
  const userCtx = await browser.newContext();
  const user = await userCtx.newPage();
  await user.goto("/signup");
  await user.getByLabel("Full name").fill(USER.name);
  await user.getByLabel("Email").fill(USER.email);
  await user.getByLabel("Password").fill(USER.password);
  await user.getByRole("button", { name: /create account/i }).click();
  await expect(user).toHaveURL(/\/dashboard/, { timeout: 60_000 });

  // Normal users cannot see admin pages at all.
  const adminRes = await user.goto("/dashboard/admin/access");
  expect(adminRes?.status()).toBe(404);

  // The owner switches the instance to Private.
  const ownerCtx = await browser.newContext();
  const owner = await ownerCtx.newPage();
  await login(owner, OWNER.email, OWNER.password);
  await owner.getByLabel("Authentication code").fill(await nextCode());
  await owner.getByRole("button", { name: "Verify" }).click();
  await expect(owner).toHaveURL(/\/dashboard/, { timeout: 60_000 });
  await owner.goto("/dashboard/admin/access");
  await owner.getByRole("radio", { name: /^Private/ }).check();
  await owner.getByRole("button", { name: "Save access settings" }).click();
  await expect(owner.getByRole("status").filter({ hasText: /saved/i })).toBeVisible();

  // The user's very next request is blocked and their session is revoked.
  await user.goto("/dashboard");
  await expect(user).toHaveURL(/\/private/);
  await user.goto("/dashboard");
  await expect(user).toHaveURL(/\/(login|private)/);

  // Signing in again is refused while the instance is private.
  await login(user, USER.email, USER.password);
  await expect(user).not.toHaveURL(/\/dashboard/, { timeout: 60_000 });

  // The owner is unaffected.
  await owner.goto("/dashboard");
  await expect(owner).toHaveURL(/\/dashboard/, { timeout: 60_000 });

  await userCtx.close();
  await ownerCtx.close();
});
