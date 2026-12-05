/** Uniform result for Server Actions called from client forms. */
export type ActionResult<T = undefined> =
  | { ok: true; data: T; message?: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string>; code?: "fresh_mfa_required" };

export const ok = <T>(data: T, message?: string): ActionResult<T> => ({ ok: true, data, message });
export const fail = (error: string, fieldErrors?: Record<string, string>): ActionResult<never> => ({ ok: false, error, fieldErrors });

/** Flatten zod issues into field errors. */
export function zodFieldErrors(issues: { path: PropertyKey[]; message: string }[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of issues) {
    const key = issue.path.map(String).join(".");
    if (key && !out[key]) out[key] = issue.message;
  }
  return out;
}

/** Sensitive action attempted without a recent second factor (BP 8.4). */
export const needsFreshMfa = (): ActionResult<never> => ({
  ok: false,
  error: "Confirm your two-factor code to continue.",
  code: "fresh_mfa_required",
});
