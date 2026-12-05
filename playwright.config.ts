import { randomBytes } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";
import { config } from "dotenv";

/**
 * E2E runs a real Next server against the disposable TEST database only.
 * Locally: `pnpm e2e` (uses `next dev`). CI: `E2E_PROD=1` serves the production build.
 */
const { TEST_DATABASE_URL: fromFile } = config({ quiet: true, processEnv: {} }).parsed ?? {};
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL ?? fromFile;
if (!TEST_DATABASE_URL) throw new Error("Set TEST_DATABASE_URL (a disposable database) to run E2E tests.");

const PORT = Number(process.env.E2E_PORT ?? 3100);
const baseURL = `http://localhost:${PORT}`;
process.env.TEST_DATABASE_URL = TEST_DATABASE_URL;
process.env.E2E_SETUP_TOKEN ??= randomBytes(24).toString("base64url");

const serverEnv = {
  DB_DRIVER: "node-postgres",
  DATABASE_URL: TEST_DATABASE_URL,
  DIRECT_DATABASE_URL: TEST_DATABASE_URL,
  APP_URL: baseURL,
  AUTH_SECRET: randomBytes(48).toString("base64url"),
  KEY_ENCRYPTION_SECRET: randomBytes(32).toString("base64"),
  SETUP_TOKEN: process.env.E2E_SETUP_TOKEN,
  LATEX_WORKER_SECRET: randomBytes(32).toString("base64url"),
  LOG_LEVEL: "warn",
};

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  // `next dev` compiles each route on first visit, which is slow on Windows.
  timeout: process.env.E2E_PROD ? 120_000 : 300_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: { baseURL, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: process.env.E2E_PROD ? `pnpm exec next start -p ${PORT}` : `pnpm exec next dev -p ${PORT}`,
    url: `${baseURL}/api/health`,
    reuseExistingServer: false,
    timeout: 180_000,
    env: serverEnv,
    stdout: "ignore",
    stderr: "pipe",
  },
});
