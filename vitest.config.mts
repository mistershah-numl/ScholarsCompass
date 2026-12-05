import { config } from "dotenv";
import { defineConfig } from "vitest/config";

// Only the disposable test database is taken from .env; tests never see the app's own DB URLs.
const { TEST_DATABASE_URL } = config({ quiet: true }).parsed ?? {};

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    environment: "node",
    include: ["**/*.test.ts", "**/*.test.mjs"],
    exclude: ["node_modules/**", ".next/**", "e2e/**"],
    env: TEST_DATABASE_URL && !process.env.TEST_DATABASE_URL ? { TEST_DATABASE_URL } : {},
    // Integration tests touching the DB share one database; keep them serial.
    fileParallelism: false,
  },
});
