import { z } from "zod";

const optionalSecret = z.string().trim().max(500);
const fromAddress = z.string().trim().min(3, "Enter a sender, e.g. Scholar Compass <no-reply@your.domain>").max(254);

export const emailFormSchema = z.discriminatedUnion("provider", [
  z.object({ provider: z.literal("none") }),
  z.object({ provider: z.literal("resend"), from: fromAddress, apiKey: optionalSecret }),
  z.object({
    provider: z.literal("smtp"),
    from: fromAddress,
    host: z.string().trim().min(1, "Enter the SMTP host").max(253),
    port: z.coerce.number<string | number>().int().min(1).max(65535),
    secure: z.boolean(),
    user: z.string().trim().max(254),
    password: optionalSecret,
  }),
]);

export const signInFormSchema = z.object({
  googleClientId: z.string().trim().max(300),
  googleClientSecret: optionalSecret,
  clearGoogle: z.boolean(),
  turnstileSiteKey: z.string().trim().max(200),
  turnstileSecret: optionalSecret,
  clearTurnstile: z.boolean(),
});

export const mailboxImportFormSchema = z.object({
  microsoftClientId: z.string().trim().max(300),
  microsoftClientSecret: optionalSecret,
  microsoftTenant: z
    .string()
    .trim()
    .max(100)
    .regex(/^[A-Za-z0-9.-]*$/, "Use common, organizations, consumers, a tenant ID or a domain"),
  clearMicrosoft: z.boolean(),
  adminMailVisibility: z.boolean(),
});
