import type { ElevatedRole } from "@/lib/constants";

export type UserAdminAction =
  | "suspend"
  | "ban"
  | "reactivate"
  | "revoke_sessions"
  | "make_admin"
  | "remove_admin"
  | "manage_keys"
  | "view_key"
  | "set_ai_override"
  | "adjust_credits"
  | "impersonate";

/**
 * Who may act on whom (BP §2.2):
 *  - nobody acts on the owner (ownership transfer is a separate, owner-only flow);
 *  - only the owner acts on admins or changes roles;
 *  - nobody acts on themselves here (use Settings for your own account).
 */
export function canAdminister(
  actor: { id: string; role: ElevatedRole | null },
  target: { id: string; role: ElevatedRole | null },
  action: UserAdminAction,
): { ok: true } | { ok: false; reason: string } {
  if (actor.role === null) return { ok: false, reason: "Only administrators can manage users." };
  if (actor.id === target.id) return { ok: false, reason: "You cannot do this to your own account." };
  if (target.role === "owner") return { ok: false, reason: "The owner account cannot be changed by other administrators." };
  if ((action === "make_admin" || action === "remove_admin") && actor.role !== "owner") {
    return { ok: false, reason: "Only the owner can change administrator roles." };
  }
  if (target.role === "admin" && actor.role !== "owner") {
    return { ok: false, reason: "Only the owner can manage other administrators." };
  }
  if (action === "make_admin" && target.role === "admin") return { ok: false, reason: "This user is already an administrator." };
  if (action === "remove_admin" && target.role !== "admin") return { ok: false, reason: "This user is not an administrator." };
  return { ok: true };
}
