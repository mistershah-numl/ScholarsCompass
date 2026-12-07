import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// §4.1: every AI call goes through lib/ai (resolveClient). Direct SDK imports elsewhere are forbidden.
const AI_SDK_PATTERNS = {
  // A regex, not gitignore globs: the glob "ai" would also match "@/lib/ai/...".
  regex: "^(ai(/.*)?|@ai-sdk/.+|@anthropic-ai/.+|openai(/.*)?|@google/genai|@google/generative-ai|groq-sdk|@openrouter/.+)$",
  message: "AI SDKs may only be imported inside lib/ai. Use resolveClient() from '@/lib/ai/providers'.",
};

// §1A: lib/db/index.ts is the only place that opens a database connection.
const DB_DRIVER_PATTERNS = {
  group: ["@neondatabase/serverless", "pg", "postgres", "drizzle-orm/neon-serverless", "drizzle-orm/node-postgres", "drizzle-orm/node-postgres/*"],
  message: "Database drivers may only be imported in lib/db. Import { db } from '@/lib/db'.",
};

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      "no-restricted-imports": ["error", { patterns: [AI_SDK_PATTERNS, DB_DRIVER_PATTERNS] }],
    },
  },
  {
    files: ["lib/ai/**"],
    rules: { "no-restricted-imports": ["error", { patterns: [DB_DRIVER_PATTERNS] }] },
  },
  {
    files: ["lib/db/**", "scripts/db/**", "tests/**", "e2e/global-setup.ts", "**/*.test.ts"],
    rules: { "no-restricted-imports": ["error", { patterns: [AI_SDK_PATTERNS] }] },
  },
  {
    // AI integration tests drive lib/ai with the SDK's mock models; they open no DB connection themselves.
    files: ["tests/integration/ai.test.ts", "tests/integration/chat-credits.test.ts"],
    rules: { "no-restricted-imports": "off" },
  },
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", "drizzle/**", "workers/**/node_modules/**", "test-results/**", "playwright-report/**"]),
]);

export default eslintConfig;
