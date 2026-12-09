import { expect, test, type Page } from "@playwright/test";
import { currentStep, generateTotpCode } from "../lib/auth/totp";

/**
 * Phase 1 exit check: fresh DB → wizard → owner login with 2FA;
 * switching to Private blocks a normal user.
 * Phase 3 exit check: signup → onboarding → every field persists after reload.
 */
const OWNER = { name: "Olive Owner", email: "owner@e2e.test", password: "amber lantern quietly 42" };
const USER = { name: "Uma User", email: "user@e2e.test", password: "velvet harbor morning 77" };
const LEARNER = { name: "Lina Learner", email: "learner@e2e.test", password: "copper meadow lantern 19" };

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
  await expect(page.getByRole("complementary", { name: "Sidebar" }).getByRole("link", { name: "Audit log" })).toBeVisible();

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

test("a new user completes onboarding and every field persists after reload", async ({ page }) => {
  await page.goto("/signup");
  await page.getByLabel("Full name").fill(LEARNER.name);
  await page.getByLabel("Email").fill(LEARNER.email);
  await page.getByLabel("Password").fill(LEARNER.password);
  await page.getByRole("button", { name: /create account/i }).click();
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 60_000 });

  // Step 1: about you
  await expect(page.getByRole("heading", { name: "About you" })).toBeVisible({ timeout: 60_000 });
  await page.getByLabel("Preferred name (optional)").fill("Lina");
  await page.getByLabel("Citizenship").fill("Pakistan");
  await page.getByLabel("Country of residence").selectOption({ label: "Canada" });
  await page.getByLabel("City (optional)").fill("Chicoutimi");
  await page.getByLabel("Time zone").selectOption("America/Toronto");
  await page.getByRole("button", { name: "Add language" }).click();
  await page.getByLabel("Language", { exact: true }).fill("Urdu");
  await page.getByLabel("Level", { exact: true }).selectOption("native");
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page).toHaveURL(/step=2/, { timeout: 60_000 });

  await page.goto("/onboarding?step=1");
  await expect(page.getByLabel("Preferred name (optional)")).toHaveValue("Lina");
  await expect(page.getByRole("list", { name: "Selected" }).getByText("Pakistan")).toBeVisible();
  await expect(page.getByLabel("Country of residence")).toHaveValue("CA");
  await expect(page.getByLabel("City (optional)")).toHaveValue("Chicoutimi");
  await expect(page.getByLabel("Time zone")).toHaveValue("America/Toronto");
  await expect(page.getByLabel("Language", { exact: true })).toHaveValue("Urdu");
  await expect(page.getByLabel("Level", { exact: true })).toHaveValue("native");

  // Step 2: education
  await page.goto("/onboarding?step=2");
  await page.getByLabel("Current status").selectOption("undergraduate_graduate");
  await page.getByRole("button", { name: "Add degree" }).click();
  await page.getByLabel("Level", { exact: true }).selectOption("bachelor");
  await page.getByLabel("Field of study").fill("Computer Science");
  await page.getByLabel("Institution").fill("National University of Modern Languages");
  await page.getByLabel("Country", { exact: true }).selectOption({ label: "Pakistan" });
  await page.getByLabel("Start").fill("2019-09");
  await page.getByLabel("End (or expected)").fill("2023-06");
  await page.getByLabel("GPA (optional)").fill("3.6");
  await page.getByRole("button", { name: "Add test" }).click();
  await page.getByLabel("Overall").fill("7.5");
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page).toHaveURL(/step=3/, { timeout: 60_000 });

  await page.goto("/onboarding?step=2");
  await expect(page.getByLabel("Current status")).toHaveValue("undergraduate_graduate");
  await expect(page.getByLabel("Level", { exact: true })).toHaveValue("bachelor");
  await expect(page.getByLabel("Field of study")).toHaveValue("Computer Science");
  await expect(page.getByLabel("Institution")).toHaveValue("National University of Modern Languages");
  await expect(page.getByLabel("Country", { exact: true })).toHaveValue("PK");
  await expect(page.getByLabel("Start")).toHaveValue("2019-09");
  await expect(page.getByLabel("End (or expected)")).toHaveValue("2023-06");
  await expect(page.getByLabel("GPA (optional)")).toHaveValue("3.6");
  await expect(page.getByLabel("Overall")).toHaveValue("7.5");

  // Step 3: goals
  await page.goto("/onboarding?step=3");
  await page.getByRole("checkbox", { name: /Research master/ }).check();
  await page.getByLabel("Fields and topics").fill("IoT security");
  await page.getByLabel("Fields and topics").press("Enter");
  await page.getByLabel("Fields and topics").fill("Blockchain");
  await page.getByLabel("Fields and topics").press("Enter");
  await page.getByLabel("Target countries").fill("Canada");
  await page.getByRole("radio", { name: "Fully funded only" }).check();
  await page.getByLabel("Yearly budget (optional)").fill("12000");
  await page.getByLabel("Currency").selectOption("CAD");
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page).toHaveURL(/step=4/, { timeout: 60_000 });

  await page.goto("/onboarding?step=3");
  await expect(page.getByRole("checkbox", { name: /Research master/ })).toBeChecked();
  await expect(page.getByRole("button", { name: "Remove IoT security" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove Blockchain" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove Canada" })).toBeVisible();
  await expect(page.getByRole("radio", { name: "Fully funded only" })).toBeChecked();
  await expect(page.getByLabel("Yearly budget (optional)")).toHaveValue("12000");
  await expect(page.getByLabel("Currency")).toHaveValue("CAD");

  // Step 4: experience and preferences
  await page.goto("/onboarding?step=4");
  await page.getByRole("button", { name: "Add skill" }).click();
  await page.getByLabel("Skill 1", { exact: true }).fill("Python");
  await page.getByLabel("Research interests (optional)").fill("Securing IoT networks with lightweight cryptography.");
  await page.getByLabel("GitHub").fill("https://github.com/lina-learner");
  await page.getByRole("button", { name: "Finish" }).click();
  await expect(page.getByRole("heading", { name: "Your profile is ready" })).toBeVisible({ timeout: 60_000 });

  await page.goto("/onboarding?step=4");
  await expect(page.getByLabel("Skill 1", { exact: true })).toHaveValue("Python");
  await expect(page.getByLabel("Research interests (optional)")).toHaveValue("Securing IoT networks with lightweight cryptography.");
  await expect(page.getByLabel("GitHub")).toHaveValue("https://github.com/lina-learner");

  // The dashboard and profile reflect the saved data.
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "Welcome, Lina" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("IoT security, Blockchain")).toBeVisible();
  await page.goto("/dashboard/profile");
  await expect(page.getByLabel("City (optional)")).toHaveValue("Chicoutimi");
});

test("Phase 4: empty states are honest; a hand-added opportunity reaches applications and deadlines", async ({ page }) => {
  await login(page, LEARNER.email, LEARNER.password);
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 60_000 });

  await page.goto("/dashboard/applications");
  await expect(page.getByText(/No applications yet/)).toBeVisible({ timeout: 60_000 });
  await page.goto("/dashboard/deadlines");
  await expect(page.getByText(/No deadlines/)).toBeVisible({ timeout: 60_000 });

  // Add one by hand, with a deadline far in the future.
  const year = new Date().getFullYear() + 1;
  await page.goto("/dashboard/opportunities/new");
  await page.getByLabel("Official link").fill("https://example.edu/msc-security");
  await page.getByLabel("Title").fill("MSc in Network Security");
  await page.getByLabel("University or institution (optional)").fill("Example University");
  await page.getByRole("button", { name: "Add deadline" }).click();
  await page.getByLabel("Date", { exact: true }).fill(`${year}-01-15`);
  await page.getByRole("button", { name: "Add and save" }).click();
  await expect(page).toHaveURL(/\/dashboard\/opportunities\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  await expect(page.getByRole("heading", { name: "MSc in Network Security" })).toBeVisible();

  // It shows on the board and in the deadline list.
  await page.goto("/dashboard/applications?view=list");
  await expect(page.getByText("MSc in Network Security").first()).toBeVisible({ timeout: 60_000 });
  await page.goto("/dashboard/deadlines");
  await expect(page.getByText("MSc in Network Security").first()).toBeVisible({ timeout: 60_000 });
  await page.goto("/dashboard/opportunities?tab=saved");
  await expect(page.getByText("MSc in Network Security").first()).toBeVisible({ timeout: 60_000 });
  await page.goto("/dashboard/opportunities?tab=catalog");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 60_000 });
  await page.goto("/dashboard/opportunities");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 60_000 });
  await page.goto("/dashboard");
  await expect(page.getByText("MSc in Network Security").first()).toBeVisible({ timeout: 60_000 });
});

test("Phase 5: a hand-added professor moves to Closed when declined, and stays there after reload", async ({ page }) => {
  await login(page, LEARNER.email, LEARNER.password);
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 60_000 });

  // Empty states say why they are empty.
  await page.goto("/dashboard/professors?tab=to_contact");
  await expect(page.getByText(/No one to contact yet/)).toBeVisible({ timeout: 60_000 });
  await page.goto("/dashboard/professors?tab=catalog");
  await expect(page.getByText(/The catalog is empty/)).toBeVisible({ timeout: 60_000 });
  await page.goto("/dashboard/professors");
  await expect(page.getByRole("button", { name: "Find professors" })).toBeVisible({ timeout: 60_000 });

  // Add one by hand (no email typed, so nothing is fetched).
  await page.goto("/dashboard/professors/new");
  await page.getByLabel("Full name").fill("Ada Lovelace");
  await page.getByLabel("University").fill("Example University");
  await page.getByLabel("Official profile link").fill("https://cs.example.edu/people/ada-lovelace");
  await page.getByRole("button", { name: "Add professor" }).click();
  await expect(page).toHaveURL(/\/dashboard\/professors\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  await expect(page.getByRole("heading", { name: "Ada Lovelace" })).toBeVisible();
  await expect(page.getByText(/Addresses are never guessed/)).toBeVisible();

  await page.goto("/dashboard/professors?tab=to_contact");
  await expect(page.getByRole("link", { name: "Ada Lovelace" })).toBeVisible({ timeout: 60_000 });

  // Declining moves the professor to the Closed tab.
  await page.getByLabel("Status for Ada Lovelace").selectOption("declined");
  await expect(page.getByText("Moved to Closed.")).toBeVisible({ timeout: 60_000 });
  await page.reload();
  await expect(page.getByText(/No one to contact yet/)).toBeVisible({ timeout: 60_000 });
  await page.goto("/dashboard/professors?tab=closed");
  await expect(page.getByRole("link", { name: "Ada Lovelace" })).toBeVisible({ timeout: 60_000 });
  await page.reload();
  await expect(page.getByLabel("Status for Ada Lovelace")).toHaveValue("declined", { timeout: 60_000 });

  // The detail page keeps the status and the timeline records the change.
  await page.getByRole("link", { name: "Ada Lovelace" }).click();
  await expect(page).toHaveURL(/\/dashboard\/professors\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  await page.getByRole("link", { name: "Outreach", exact: true }).click();
  await expect(page.getByText("Status changed to Declined")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("Saved to your list")).toBeVisible();
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "Professors" })).toBeVisible({ timeout: 60_000 });
});

test("Phase 5b: mailbox import explains itself before connecting and is empty until connected", async ({ page }) => {
  await login(page, LEARNER.email, LEARNER.password);
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 60_000 });

  await page.goto("/dashboard/settings/mailboxes");
  await expect(page.getByRole("heading", { name: "Connected mailboxes" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("What happens when you connect")).toBeVisible();
  await expect(page.getByText(/Imported mail is private to you/)).toBeVisible();
  await expect(page.getByText(/No mailbox is connected\. Nothing is imported/)).toBeVisible();
  // No provider is configured on the test site, so there is no connect button.
  await expect(page.getByText(/Gmail: not set up by the site administrator/)).toBeVisible();

  // Connecting without accepting the disclosure is refused.
  await page.goto("/api/mailbox/connect/gmail");
  await expect(page).toHaveURL(/\/dashboard\/settings\/mailboxes\?error=/, { timeout: 60_000 });
  await expect(page.getByRole("alert").filter({ hasText: /not set up|disclosure/ })).toBeVisible();

  await page.goto("/dashboard/professors/mailbox");
  await expect(page.getByText(/No mailbox is connected, so there is nothing to show/)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("link", { name: "Connect Gmail or Outlook" })).toBeVisible();
});

test("Phase 6: Coach and contextual chat are reachable and honest when empty", async ({ page }) => {
  await login(page, LEARNER.email, LEARNER.password);
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 60_000 });
  await page.goto("/dashboard/coach");
  await expect(page.getByRole("heading", { name: "Coach", level: 1 })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("Start a chat on the left.", { exact: false })).toBeVisible();
  await expect(page.getByLabel("New chat")).toBeVisible();
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page).toHaveURL(/\/dashboard\/coach\?thread=[0-9a-f-]{36}$/, { timeout: 60_000 });
  await expect(page.getByLabel("Message")).toBeVisible();
  await page.goto("/dashboard/admin/credits");
  await expect(page.getByText(/This page could not be found|404/)).toBeVisible({ timeout: 60_000 });
});


test("Phase 7: the documents library explains why uploads are off without storage", async ({ page }) => {
  await login(page, LEARNER.email, LEARNER.password);
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 60_000 });
  await page.goto("/dashboard/documents");
  await expect(page.getByRole("heading", { name: "Documents", level: 1 })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/No documents yet/)).toBeVisible();
  await expect(page.getByText(/used/)).toBeVisible();
});

test("Phase 8: projects and CVs start empty, and a project can be added and edited", async ({ page }) => {
  await login(page, LEARNER.email, LEARNER.password);
  await expect(page).toHaveURL(/dashboard/, { timeout: 60_000 });
  await page.goto("/dashboard/cvs");
  await expect(page.getByText(/No CV yet/)).toBeVisible({ timeout: 60_000 });
  await page.goto("/dashboard/projects");
  await expect(page.getByText(/No projects yet/)).toBeVisible({ timeout: 60_000 });
  await page.getByRole("link", { name: "New project" }).click();
  await page.getByLabel("Title").fill("IoT intrusion detection");
  await page.getByLabel("One-line summary").fill("Detecting attacks on smart-home devices.");
  await page.getByRole("button", { name: "Add project" }).click();
  await expect(page).toHaveURL(/\/dashboard\/projects\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  await expect(page.getByRole("heading", { name: "IoT intrusion detection" })).toBeVisible();
  await expect(page.getByText("Nothing linked yet.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("One-line summary")).toHaveValue("Detecting attacks on smart-home devices.", { timeout: 60_000 });
});

test("Phase 9: plans page is honest when nothing is offered, and admin pages are hidden from users", async ({ page }) => {
  await login(page, LEARNER.email, LEARNER.password);
  await expect(page).toHaveURL(/dashboard/, { timeout: 60_000 });
  await page.goto("/dashboard/plans");
  await expect(page.getByRole("heading", { name: "Plans and credits", level: 1 })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("No plans are offered on this site yet.")).toBeVisible();
  await expect(page.getByText("No credit activity yet.")).toBeVisible();
  await page.goto("/dashboard/admin/payments");
  await expect(page.getByText(/This page could not be found|404/)).toBeVisible({ timeout: 60_000 });
});

test("Phase 10: admin system and AI logs pages stay hidden from regular users", async ({ page }) => {
  await login(page, LEARNER.email, LEARNER.password);
  await expect(page).toHaveURL(/dashboard/, { timeout: 60_000 });
  for (const path of ["/dashboard/admin/system", "/dashboard/admin/ai/logs", "/dashboard/admin/users/export"]) {
    const res = await page.goto(path);
    expect(res?.status()).toBe(404);
  }
  // A forged "view as" cookie gives no access and blocks nothing it shouldn't: reads still work.
  await page.context().addCookies([{ name: "sc_view_as", value: "11111111-2222-3333-4444-555555555555.rw.forged", url: page.url() }]);
  await page.goto("/dashboard");
  await expect(page.getByText(/Viewing as/)).toHaveCount(0);
  await page.context().clearCookies({ name: "sc_view_as" });
});

test("Phase 11: search palette, spreadsheet import and automation settings", async ({ page }) => {
  await login(page, LEARNER.email, LEARNER.password);
  await expect(page).toHaveURL(/dashboard/, { timeout: 60_000 });
  // Ctrl+K opens global search; pages and actions are offered before typing.
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("combobox")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("combobox").fill("project");
  await expect(page.getByRole("option", { name: /New project/ })).toBeVisible();
  await page.keyboard.press("Escape");
  // Import page explains the format; nothing happens until a file is chosen.
  await page.goto("/dashboard/import");
  await expect(page.getByRole("heading", { name: "Import from a spreadsheet" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("button", { name: /Choose a CSV file/ })).toBeVisible();
  // Auto-recommendation options are on the notifications page.
  await page.goto("/dashboard/settings/notifications");
  await expect(page.getByLabel("Look for", { exact: true })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByLabel("When (your time zone)", { exact: true })).toBeVisible();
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
  await expect(user).toHaveURL(/\/onboarding/, { timeout: 60_000 });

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
  // The catalog console renders for admins (Phase 4); the learner's item is private, so the queue is empty.
  await owner.goto("/dashboard/admin/catalog");
  await expect(owner.getByText("Nothing waiting for review.")).toBeVisible({ timeout: 60_000 });
  await owner.goto("/dashboard/admin/catalog?tab=records&view=private");
  await expect(owner.getByText("MSc in Network Security")).toBeVisible({ timeout: 60_000 });
  await owner.goto("/dashboard/admin/catalog?tab=merge");
  await expect(owner.getByText("No likely duplicates found.")).toBeVisible({ timeout: 60_000 });
  await owner.goto("/dashboard/admin/catalog?entity=professors&tab=records&view=private");
  await expect(owner.getByText("Ada Lovelace")).toBeVisible({ timeout: 60_000 });
  await owner.goto("/dashboard/admin/catalog?entity=professors&tab=merge");
  await expect(owner.getByText("No likely duplicates found.")).toBeVisible({ timeout: 60_000 });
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
