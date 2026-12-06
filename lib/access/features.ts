import type { FeatureFlag, FeatureFlags } from "@/lib/constants";

/** Feature flags (BP §3): On for everyone (default), admins only, or Off. */
export function featureAllowed(flags: FeatureFlags, flag: FeatureFlag, isAdmin: boolean): boolean {
  const state = flags[flag] ?? "on";
  return state === "on" || (state === "admins" && isAdmin);
}

export function featureOffMessage(flags: FeatureFlags, flag: FeatureFlag): string {
  return (flags[flag] ?? "on") === "admins" ? "This feature is limited to administrators for now." : "This feature is turned off on this site.";
}
