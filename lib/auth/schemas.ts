import { z } from "zod";
import { PASSWORD_MAX, PASSWORD_MIN } from "@/lib/constants";

/** Shared by client forms and Server Actions (BP: Zod shared between client and server). */
export const emailField = z.string().trim().min(1, "Enter your email").max(254).email("Enter a valid email address");
export const newPasswordField = z
  .string()
  .min(PASSWORD_MIN, `Use at least ${PASSWORD_MIN} characters`)
  .max(PASSWORD_MAX, `Use at most ${PASSWORD_MAX} characters`);
export const nameField = z.string().trim().min(1, "Enter your name").max(120, "Use at most 120 characters");
export const otpField = z
  .string()
  .trim()
  .min(6, "Enter the 6-digit code or a recovery code")
  .max(20, "That code is too long");

export const loginSchema = z.object({
  email: emailField,
  password: z.string().min(1, "Enter your password").max(PASSWORD_MAX),
  next: z.string().max(500).optional(),
});

export const signupSchema = z.object({
  name: nameField,
  email: emailField,
  password: newPasswordField,
  invite: z.string().trim().max(200).optional(),
  turnstileToken: z.string().max(4096).optional(),
});

export const secondFactorSchema = z.object({ code: otpField, next: z.string().max(500).optional() });
export const totpConfirmSchema = z.object({ code: z.string().trim().regex(/^\d{3}\s?\d{3}$/, "Enter the 6-digit code from your app") });

export const forgotPasswordSchema = z.object({ email: emailField });
export const resetPasswordSchema = z
  .object({ token: z.string().min(10).max(200), password: newPasswordField, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "The passwords do not match" });

export const changePasswordSchema = z
  .object({ current: z.string().min(1, "Enter your current password").max(PASSWORD_MAX), password: newPasswordField, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "The passwords do not match" });

/** Only same-site relative paths are accepted as post-login destinations. */
export function safeNext(next: string | null | undefined, fallback = "/dashboard"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  return next;
}
