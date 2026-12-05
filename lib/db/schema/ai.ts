import { sql } from "drizzle-orm";
import {
  bigserial,
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./auth";

/**
 * Platform and user API keys (BP §4.2). The secret is AES-256-GCM sealed with
 * the row id bound as additional data; only `last4` is ever shown.
 */
export const apiKeys = pgTable(
  "api_keys",
  {
    id: uuid("id").primaryKey(),
    ownerType: text("owner_type", { enum: ["platform", "user"] }).notNull(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    label: text("label").notNull(),
    ciphertext: text("ciphertext").notNull(),
    iv: text("iv").notNull(),
    authTag: text("auth_tag").notNull(),
    keyVersion: integer("key_version").notNull(),
    last4: text("last4").notNull(),
    status: text("status", { enum: ["active", "invalid", "revoked", "quota_exceeded"] }).notNull().default("active"),
    statusMessage: text("status_message"),
    isDefault: boolean("is_default").notNull().default(false),
    /** User keys only: monthly spend cap in USD, estimated from token counts. */
    monthlyCapUsd: numeric("monthly_cap_usd", { precision: 10, scale: 2, mode: "number" }),
    /** User keys only: preferred model, from the admin-approved list. */
    preferredModel: text("preferred_model"),
    /** When the user accepted the "administrators can view keys" notice for this key. */
    visibilityAcknowledgedAt: timestamp("visibility_acknowledged_at", { withTimezone: true }),
    lastTestedAt: timestamp("last_tested_at", { withTimezone: true }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    createdBy: uuid("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "api_keys_owner_check",
      sql`(${t.ownerType} = 'platform' and ${t.userId} is null) or (${t.ownerType} = 'user' and ${t.userId} is not null)`,
    ),
    check("api_keys_status_check", sql`${t.status} in ('active','invalid','revoked','quota_exceeded')`),
    check(
      "api_keys_provider_check",
      sql`${t.provider} in ('anthropic','openai','google','openrouter','groq','tavily','brave','serper','exa')`,
    ),
    check("api_keys_cap_check", sql`${t.monthlyCapUsd} is null or ${t.monthlyCapUsd} >= 0`),
    index("api_keys_user_idx").on(t.userId),
    uniqueIndex("api_keys_platform_default").on(t.provider).where(sql`${t.ownerType} = 'platform' and ${t.isDefault}`),
    uniqueIndex("api_keys_user_default").on(t.userId, t.provider).where(sql`${t.ownerType} = 'user' and ${t.isDefault}`),
  ],
);

/** Feature → provider/model mapping (BP §4.4). */
export const modelConfigs = pgTable("model_configs", {
  feature: text("feature").primaryKey(),
  provider: text("provider").notNull(),
  model: text("model").notNull(),
  temperature: real("temperature"),
  maxOutputTokens: integer("max_output_tokens").notNull(),
  timeoutMs: integer("timeout_ms").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid("updated_by"),
});

/** Editable price table, USD per 1M tokens. */
export const modelPrices = pgTable(
  "model_prices",
  {
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    inputPerMtok: numeric("input_per_mtok", { precision: 12, scale: 6, mode: "number" }).notNull(),
    outputPerMtok: numeric("output_per_mtok", { precision: 12, scale: 6, mode: "number" }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.provider, t.model] }),
    check("model_prices_nonneg", sql`${t.inputPerMtok} >= 0 and ${t.outputPerMtok} >= 0`),
  ],
);

/** One row per AI or search request (metadata always stored, BP §5.4). */
export const aiUsage = pgTable(
  "ai_usage",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    requestId: uuid("request_id").notNull().unique("ai_usage_request_key"),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    feature: text("feature").notNull(),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    keySource: text("key_source", { enum: ["platform", "user"] }).notNull(),
    keyId: uuid("key_id").references(() => apiKeys.id, { onDelete: "set null" }),
    tokensIn: integer("tokens_in").notNull().default(0),
    tokensOut: integer("tokens_out").notNull().default(0),
    estCostUsd: numeric("est_cost_usd", { precision: 12, scale: 6, mode: "number" }),
    latencyMs: integer("latency_ms").notNull().default(0),
    status: text("status", { enum: ["ok", "error"] }).notNull(),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("ai_usage_user_idx").on(t.userId, t.createdAt),
    index("ai_usage_key_idx").on(t.keyId, t.createdAt),
    index("ai_usage_created_idx").on(t.createdAt),
    index("ai_usage_source_idx").on(t.keySource, t.createdAt),
  ],
);

/** Full prompt/response bodies, only when AI logging is on; purged by retention. */
export const aiLogs = pgTable("ai_logs", {
  requestId: uuid("request_id")
    .primaryKey()
    .references(() => aiUsage.requestId, { onDelete: "cascade" }),
  prompt: jsonb("prompt"),
  response: jsonb("response"),
  toolCalls: jsonb("tool_calls"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
