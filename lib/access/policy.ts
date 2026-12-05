import type { AccessMode, ElevatedRole, FeatureFlag, FeatureFlags, UserStatus } from "@/lib/constants";

/**
 * Pure access rules (BP §3). No I/O here, so every combination is unit-tested.
 */

/** Normalise an allowlist pattern: exact email, domain, or `*.domain`. Returns null if invalid. */
export function normalizeAllowlistPattern(input: string): string | null {
  const value = input.trim().toLowerCase();
  if (/^[^\s@]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(value)) return value;
  const domain = value.replace(/^@/, "");
  if (/^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain)) return domain;
  return null;
}

export function matchesAllowlist(email: string, patterns: string[]): boolean {
  const lower = email.trim().toLowerCase();
  const at = lower.lastIndexOf("@");
  if (at < 1) return false;
  const domain = lower.slice(at + 1);
  return patterns.some((raw) => {
    const pattern = raw.toLowerCase();
    if (pattern.includes("@")) return pattern === lower;
    if (pattern.startsWith("*.")) {
      const base = pattern.slice(2);
      return domain === base || domain.endsWith(`.${base}`);
    }
    return domain === pattern;
  });
}

export type RegistrationInput = {
  mode: AccessMode;
  setupComplete: boolean;
  email: string;
  allowlist: string[];
  /** Result of looking up the supplied invite code, if any. */
  invite: { valid: true } | { valid: false; reason: "missing" | "unknown" | "expired" | "used_up" | "revoked" };
};

export type RegistrationDecision =
  | { ok: true; consumesInvite: boolean }
  | { ok: false; reason: "setup_incomplete" | "private" | "invite_required" | "invite_invalid" | "not_allowlisted" };

export function registrationDecision(input: RegistrationInput): RegistrationDecision {
  if (!input.setupComplete) return { ok: false, reason: "setup_incomplete" };
  switch (input.mode) {
    case "private":
      return { ok: false, reason: "private" };
    case "invite_only":
      if (input.invite.valid) return { ok: true, consumesInvite: true };
      return { ok: false, reason: input.invite.reason === "missing" ? "invite_required" : "invite_invalid" };
    case "allowlist":
      // A valid invite also admits someone outside the allowlist.
      if (input.invite.valid) return { ok: true, consumesInvite: true };
      return matchesAllowlist(input.email, input.allowlist) ? { ok: true, consumesInvite: false } : { ok: false, reason: "not_allowlisted" };
    case "public":
      return { ok: true, consumesInvite: input.invite.valid };
  }
}

export type AccessInput = {
  mode: AccessMode;
  maintenance: boolean;
  role: ElevatedRole | null;
  status: UserStatus;
  email: string;
  allowlist: string[];
};

export type AccessDecision = "ok" | "banned" | "suspended" | "maintenance" | "private" | "not_allowlisted";

/**
 * Whether a signed-in user may use the app right now. Evaluated on every
 * request, so switching modes takes effect on the user's next request.
 *
 * Invite-only restricts *registration*: every existing account was admitted
 * under the rules in force when it was created, so it keeps access.
 * Allowlist mode re-checks the allowlist for normal users (BP §3 table).
 */
export function accessDecision(input: AccessInput): AccessDecision {
  const elevated = input.role !== null;
  if (input.status === "banned") return "banned";
  if (input.status === "suspended") return "suspended";
  if (elevated) return "ok";
  if (input.maintenance) return "maintenance";
  if (input.mode === "private") return "private";
  if (input.mode === "allowlist" && !matchesAllowlist(input.email, input.allowlist)) return "not_allowlisted";
  return "ok";
}

export function isFeatureEnabled(flags: FeatureFlags, feature: FeatureFlag, role: ElevatedRole | null): boolean {
  const state = flags[feature] ?? "on";
  if (state === "on") return true;
  if (state === "admins") return role !== null;
  return false;
}
