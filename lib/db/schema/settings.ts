import { sql } from "drizzle-orm";
import { boolean, check, integer, jsonb, pgTable, smallint, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import type { SealedValue } from "./types";
import { users } from "./auth";

import { ACCESS_MODES, type FeatureFlags } from "@/lib/constants";

export { ACCESS_MODES, FEATURE_FLAGS } from "@/lib/constants";
export type { AccessMode, FeatureFlag, FeatureFlags, FeatureFlagState } from "@/lib/constants";

export const SETUP_STEPS = ["owner", "owner_2fa", "identity", "access", "ai_keys", "ai_policy", "ai_models", "health", "done"] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];

export type EmailSettings =
  | { provider: "none" }
  | { provider: "resend"; from: string; apiKey: SealedValue }
  | {
      provider: "smtp";
      from: string;
      host: string;
      port: number;
      secure: boolean;
      user?: string;
      password?: SealedValue;
    };

/** Single-row, versioned instance settings (BP §7). */
export const appSettings = pgTable(
  "app_settings",
  {
    id: smallint("id").primaryKey().default(1),
    version: integer("version").notNull().default(1),
    setupStep: text("setup_step", { enum: SETUP_STEPS }).notNull().default("owner"),
    setupCompletedAt: timestamp("setup_completed_at", { withTimezone: true }),

    siteName: text("site_name").notNull().default("Scholar Compass"),
    logoKey: text("logo_key"),
    supportEmail: text("support_email"),
    defaultCurrency: text("default_currency").notNull().default("USD"),

    accessMode: text("access_mode", { enum: ACCESS_MODES }).notNull().default("private"),
    maintenanceMode: boolean("maintenance_mode").notNull().default(false),
    maintenanceMessage: text("maintenance_message"),
    featureFlags: jsonb("feature_flags").$type<FeatureFlags>().notNull().default({}),

    turnstileSiteKey: text("turnstile_site_key"),
    turnstileSecret: jsonb("turnstile_secret").$type<SealedValue>(),
    googleClientId: text("google_client_id"),
    googleClientSecret: jsonb("google_client_secret").$type<SealedValue>(),
    /** Microsoft Entra app for Outlook mailbox import (BP §6A.3). Gmail import reuses the Google client. */
    microsoftClientId: text("microsoft_client_id"),
    microsoftClientSecret: jsonb("microsoft_client_secret").$type<SealedValue>(),
    microsoftTenant: text("microsoft_tenant").notNull().default("common"),
    /** Owner-controlled: may admins view users' imported mail (BP §6A.3, same rules as §5.3). Off by default. */
    adminMailVisibility: boolean("admin_mail_visibility").notNull().default(false),
    email: jsonb("email").$type<EmailSettings>().notNull().default({ provider: "none" }),
    /** AI key policy, limits and logging (BP §4.3, §4.5, §5.3, §5.4). Parsed by lib/ai/settings.ts. */
    ai: jsonb("ai").$type<Record<string, unknown>>().notNull().default({}),
    /** Credit costs and plan rules (SPEC §M), parsed by `parseCreditSettings`. */
    credits: jsonb("credits").$type<Record<string, unknown>>().notNull().default({}),
    /** Owner-set audit retention in days; null keeps audit events forever (BP §5.8). */
    auditRetentionDays: integer("audit_retention_days"),
    /** Upload limits (SPEC §J.1), parsed by `parseDocumentSettings`. */
    documents: jsonb("documents").$type<Record<string, unknown>>().notNull().default({}),
    /** Privacy/terms page inputs (BP §9). Parsed by lib/legal. */
    legal: jsonb("legal").$type<Record<string, unknown>>().notNull().default({}),

    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    updatedBy: uuid("updated_by"),
  },
  (t) => [
    check("app_settings_singleton", sql`${t.id} = 1`),
    check("app_settings_access_mode", sql`${t.accessMode} in ('private','invite_only','allowlist','public')`),
    check("app_settings_currency", sql`${t.defaultCurrency} ~ '^[A-Z]{3}$'`),
  ],
);

export const invites = pgTable(
  "invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** SHA-256 of the invite code. The code itself is shown once, at creation. */
    codeHash: text("code_hash").notNull(),
    /** Last 4 characters, to help admins tell invites apart. */
    codeHint: text("code_hint").notNull(),
    note: text("note"),
    maxUses: integer("max_uses").notNull().default(1),
    uses: integer("uses").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    /** Plan pre-assigned on redemption; FK added when plans exist (Phase 9). */
    presetPlanId: uuid("preset_plan_id"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("invites_code_hash_key").on(t.codeHash),
    check("invites_uses_check", sql`${t.uses} >= 0 and ${t.maxUses} >= 1 and ${t.uses} <= ${t.maxUses}`),
  ],
);

/** Allowlist patterns: an exact email, a domain (`uqac.ca`), or a wildcard (`*.uqac.ca`). */
export const allowlistEntries = pgTable(
  "allowlist_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pattern: text("pattern").notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("allowlist_entries_pattern_key").on(t.pattern)],
);
