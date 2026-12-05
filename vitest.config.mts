import { config } from "dotenv";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Only the disposable test database is taken from .env; tests never see the app's own DB URLs.
const { TEST_DATABASE_URL } = config({ quiet: true }).parsed ?? {};

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
    alias: { "server-only": fileURLToPath(new URL("./tests/stubs/server-only.ts", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["**/*.test.ts", "**/*.test.mjs"],
    exclude: ["node_modules/**", ".next/**", "e2e/**"],
    env: TEST_DATABASE_URL && !process.env.TEST_DATABASE_URL ? { TEST_DATABASE_URL } : {},
    setupFiles: ["./tests/setup-env.ts"],
    globalSetup: ["./tests/global-setup.ts"],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    // Integration tests share one database; keep files serial.
    fileParallelism: false,
  },
});
