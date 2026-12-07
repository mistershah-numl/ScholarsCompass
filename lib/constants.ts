/** Dependency-free constants shared by server code, schema and client components. */

export const ACCESS_MODES = ["private", "invite_only", "allowlist", "public"] as const;
export type AccessMode = (typeof ACCESS_MODES)[number];

export const FEATURE_FLAGS = [
  "discovery",
  "professor_finding",
  "mailbox_import",
  "coach",
  "contextual_chat",
  "chat_web_lookup",
  "cv_tailoring",
  "ocr",
  "payments",
  "auto_recommendations",
] as const;
export type FeatureFlag = (typeof FEATURE_FLAGS)[number];
export const FEATURE_FLAG_STATES = ["on", "admins", "off"] as const;
export type FeatureFlagState = (typeof FEATURE_FLAG_STATES)[number];
export type FeatureFlags = Partial<Record<FeatureFlag, FeatureFlagState>>;

export const USER_STATUSES = ["active", "suspended", "banned"] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const ROLES = ["owner", "admin"] as const;
export type ElevatedRole = (typeof ROLES)[number];

export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 128;

export const CURRENCIES = [
  "USD", "EUR", "GBP", "CAD", "AUD", "NZD", "CHF", "SEK", "NOK", "DKK", "JPY", "CNY", "HKD", "SGD",
  "KRW", "INR", "PKR", "BDT", "LKR", "AED", "SAR", "QAR", "TRY", "EGP", "NGN", "KES", "ZAR", "BRL", "MXN",
] as const;
