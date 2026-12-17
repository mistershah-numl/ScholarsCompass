import { z } from "zod";

/**
 * Bootstrap environment validation.
 *
 * Env vars hold ONLY bootstrap secrets and infrastructure endpoints.
 * Everything a product owner configures (site name, providers, models,
 * prices, access mode, ...) lives in the database (app_settings).
 */

const WEAK_SECRETS = new Set([
  "changeme",
  "change-me",
  "secret",
  "password",
  "test",
  "development",
  "your-secret-here",
]);

function isWeakSecret(value: string): boolean {
  const lowered = value.toLowerCase();
  if (WEAK_SECRETS.has(lowered)) return true;
  if (lowered.startsWith("replace") || lowered.startsWith("your-")) return true;
  // A single repeated character, e.g. "aaaaaaaa..."
  if (/^(.)\1+$/.test(value)) return true;
  // Too few distinct characters to carry real entropy.
  return new Set(value).size < 10;
}

const strongSecret = (name: string, minLength: number) =>
  z
    .string({ error: `${name} is required` })
    .min(minLength, `${name} must be at least ${minLength} characters`)
    .refine((v) => !isWeakSecret(v), `${name} is too weak; generate a random value`);

const base64Key32 = z
  .string({ error: "KEY_ENCRYPTION_SECRET is required" })
  .refine((v) => {
    try {
      return Buffer.from(v, "base64").length === 32 && /^[A-Za-z0-9+/]+={0,2}$/.test(v);
    } catch {
      return false;
    }
  }, "KEY_ENCRYPTION_SECRET must be exactly 32 random bytes encoded as base64 (openssl rand -base64 32)")
  .refine((v) => !isWeakSecret(Buffer.from(v, "base64").toString("hex")), "KEY_ENCRYPTION_SECRET is too weak");

/**
 * Older master keys kept during a rotation, as "version:base64,version:base64".
 * Returns null when the value is malformed.
 */
export function parsePreviousKeys(value: string | undefined): Map<number, Buffer> | null {
  const out = new Map<number, Buffer>();
  if (!value?.trim()) return out;
  for (const part of value.split(",")) {
    const match = /^\s*(\d+):([A-Za-z0-9+/]+={0,2})\s*$/.exec(part);
    if (!match) return null;
    const key = Buffer.from(match[2], "base64");
    if (key.length !== 32) return null;
    out.set(Number(match[1]), key);
  }
  return out;
}

const postgresUrl = (name: string) =>
  z
    .string({ error: `${name} is required` })
    .refine((v) => /^postgres(ql)?:\/\//.test(v), `${name} must be a postgres:// connection string`);

function hasSslRequire(url: string): boolean {
  try {
    return new URL(url).searchParams.get("sslmode") === "require";
  } catch {
    return false;
  }
}

const optionalUrl = z
  .string()
  .url()
  .optional()
  .or(z.literal("").transform(() => undefined));

const optionalString = z
  .string()
  .optional()
  .or(z.literal("").transform(() => undefined));

export const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    APP_URL: optionalUrl,

    // Database (§1A)
    DB_DRIVER: z.enum(["neon", "node-postgres"]).default("neon"),
    DATABASE_URL: postgresUrl("DATABASE_URL"),
    DIRECT_DATABASE_URL: postgresUrl("DIRECT_DATABASE_URL").optional(),

    // Bootstrap secrets (§8.11)
    AUTH_SECRET: strongSecret("AUTH_SECRET", 32),
    KEY_ENCRYPTION_SECRET: base64Key32,
    /** Version number of KEY_ENCRYPTION_SECRET; bump it when rotating (see keys:rotate-master). */
    KEY_ENCRYPTION_KEY_VERSION: z.coerce.number().int().min(1).max(1000).default(1),
    /** Previous master keys during a rotation: "1:base64,2:base64". Remove after keys:rotate-master. */
    KEY_ENCRYPTION_PREVIOUS: optionalString,
    SETUP_TOKEN: strongSecret("SETUP_TOKEN", 16),

    // Object storage (S3-compatible: R2 / S3 / MinIO)
    S3_ENDPOINT: optionalUrl,
    S3_REGION: optionalString,
    S3_BUCKET: optionalString,
    S3_ACCESS_KEY_ID: optionalString,
    S3_SECRET_ACCESS_KEY: optionalString,
    S3_FORCE_PATH_STYLE: z
      .enum(["true", "false"])
      .default("false")
      .transform((v) => v === "true"),

    // LaTeX compile worker
    LATEX_WORKER_URL: optionalUrl,
    LATEX_WORKER_SECRET: optionalString,

    // Headless-browser fetch worker for JavaScript-rendered pages (BP §6A.1 step 4)
    FETCH_WORKER_URL: optionalUrl,
    FETCH_WORKER_SECRET: optionalString,

    // Background jobs (Inngest). Without these, jobs run in-process after the request.
    INNGEST_EVENT_KEY: optionalString,
    INNGEST_SIGNING_KEY: optionalString,
    /** "1" to use a local Inngest dev server (npx inngest-cli dev). */
    INNGEST_DEV: optionalString,
    /** Self-hosted Inngest server URL. */
    INNGEST_BASE_URL: optionalUrl,
    /** Bearer secret for /api/cron (Vercel Cron or any external scheduler), when Inngest is not used. */
    CRON_SECRET: optionalString,

    // Rate limiting: Postgres by default, Upstash Redis when both are set
    UPSTASH_REDIS_REST_URL: optionalUrl,
    UPSTASH_REDIS_REST_TOKEN: optionalString,

    // Observability
    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
    SENTRY_DSN: optionalUrl,
  })
  .superRefine((env, ctx) => {
    const previous = parsePreviousKeys(env.KEY_ENCRYPTION_PREVIOUS);
    if (!previous) {
      ctx.addIssue({
        code: "custom",
        path: ["KEY_ENCRYPTION_PREVIOUS"],
        message: 'KEY_ENCRYPTION_PREVIOUS must look like "1:<base64 32 bytes>,2:<base64 32 bytes>"',
      });
    } else if ([...previous.keys()].some((v) => v >= env.KEY_ENCRYPTION_KEY_VERSION)) {
      ctx.addIssue({
        code: "custom",
        path: ["KEY_ENCRYPTION_PREVIOUS"],
        message: "Every previous key version must be lower than KEY_ENCRYPTION_KEY_VERSION",
      });
    }
    if (env.DB_DRIVER === "neon") {
      if (!hasSslRequire(env.DATABASE_URL)) {
        ctx.addIssue({
          code: "custom",
          path: ["DATABASE_URL"],
          message: "DATABASE_URL must include sslmode=require when DB_DRIVER=neon",
        });
      }
      if (!env.DIRECT_DATABASE_URL) {
        ctx.addIssue({
          code: "custom",
          path: ["DIRECT_DATABASE_URL"],
          message: "DIRECT_DATABASE_URL is required when DB_DRIVER=neon (Neon direct connection string)",
        });
      } else if (!hasSslRequire(env.DIRECT_DATABASE_URL)) {
        ctx.addIssue({
          code: "custom",
          path: ["DIRECT_DATABASE_URL"],
          message: "DIRECT_DATABASE_URL must include sslmode=require when DB_DRIVER=neon",
        });
      }
    }
    if (env.LATEX_WORKER_URL && !env.LATEX_WORKER_SECRET) {
      ctx.addIssue({
        code: "custom",
        path: ["LATEX_WORKER_SECRET"],
        message: "LATEX_WORKER_SECRET is required when LATEX_WORKER_URL is set",
      });
    }
    if (env.FETCH_WORKER_URL && !env.FETCH_WORKER_SECRET) {
      ctx.addIssue({ code: "custom", path: ["FETCH_WORKER_SECRET"], message: "FETCH_WORKER_SECRET is required when FETCH_WORKER_URL is set" });
    }
    if (env.FETCH_WORKER_SECRET && isWeakSecret(env.FETCH_WORKER_SECRET)) {
      ctx.addIssue({ code: "custom", path: ["FETCH_WORKER_SECRET"], message: "FETCH_WORKER_SECRET is too weak; generate a random value" });
    }
    if (env.INNGEST_EVENT_KEY && !env.INNGEST_DEV && !env.INNGEST_SIGNING_KEY) {
      ctx.addIssue({ code: "custom", path: ["INNGEST_SIGNING_KEY"], message: "INNGEST_SIGNING_KEY is required with INNGEST_EVENT_KEY (unless INNGEST_DEV=1)" });
    }
    if (env.CRON_SECRET && isWeakSecret(env.CRON_SECRET)) {
      ctx.addIssue({ code: "custom", path: ["CRON_SECRET"], message: "CRON_SECRET is too weak; generate a random value" });
    }
    if (env.LATEX_WORKER_SECRET && isWeakSecret(env.LATEX_WORKER_SECRET)) {
      ctx.addIssue({
        code: "custom",
        path: ["LATEX_WORKER_SECRET"],
        message: "LATEX_WORKER_SECRET is too weak; generate a random value",
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

export class EnvValidationError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Invalid environment configuration:\n${issues.map((i) => `  - ${i}`).join("\n")}`);
    this.name = "EnvValidationError";
  }
}

/** Parse an env-like record. Never echoes secret values in error messages. */
export function parseEnv(source: Record<string, string | undefined>): Env {
  // The Vercel-Neon integration injects the direct string as DATABASE_URL_UNPOOLED.
  const normalized = { ...source, DIRECT_DATABASE_URL: source.DIRECT_DATABASE_URL || source.DATABASE_URL_UNPOOLED };
  const result = envSchema.safeParse(normalized);
  if (!result.success) {
    throw new EnvValidationError(
      result.error.issues.map((issue) => {
        const key = issue.path.join(".") || "(root)";
        return `${key}: ${issue.message}`;
      }),
    );
  }
  return result.data;
}

let cached: Env | undefined;

/** Validated env for the running process. Throws EnvValidationError if invalid. */
export function getEnv(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}

/**
 * Names-only list of configuration problems (empty when the env is valid). Used by
 * proxy.ts to show an explanatory page instead of crashing on serverless hosts.
 */
export function envIssues(): string[] {
  try {
    getEnv();
    return [];
  } catch (error) {
    if (error instanceof EnvValidationError) return error.issues;
    throw error;
  }
}

/** Test helper: drop the cached env so the next getEnv() re-reads process.env. */
export function resetEnvCache(): void {
  cached = undefined;
}
