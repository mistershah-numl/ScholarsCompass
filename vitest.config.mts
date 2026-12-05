import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    environment: "node",
    include: ["**/*.test.ts", "**/*.test.mjs"],
    exclude: ["node_modules/**", ".next/**", "e2e/**"],
    // Integration tests touching the DB share one database; keep them serial.
    fileParallelism: false,
  },
});
