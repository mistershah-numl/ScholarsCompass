import nodemailer from "nodemailer";
import { open } from "@/lib/crypto/secretbox";
import type { EmailSettings } from "@/lib/db/schema";

/**
 * Outgoing email behind one interface (BP §0 rule 8). Off by default; when
 * not configured, features that need email say so honestly.
 */
export type EmailMessage = { to: string; subject: string; text: string; html?: string };

export interface EmailSender {
  readonly provider: "resend" | "smtp";
  send(message: EmailMessage): Promise<void>;
}

export class EmailNotConfiguredError extends Error {
  constructor() {
    super("Email delivery is not configured on this instance.");
    this.name = "EmailNotConfiguredError";
  }
}

export const RESEND_CONTEXT = "email:resend";
export const SMTP_CONTEXT = "email:smtp";

export function isEmailConfigured(settings: EmailSettings): boolean {
  return settings.provider !== "none";
}

export function getEmailSender(settings: EmailSettings): EmailSender | null {
  if (settings.provider === "resend") {
    const from = settings.from;
    const sealed = settings.apiKey;
    return {
      provider: "resend",
      async send(message) {
        const res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { authorization: `Bearer ${open(sealed, RESEND_CONTEXT)}`, "content-type": "application/json" },
          body: JSON.stringify({ from, to: [message.to], subject: message.subject, text: message.text, html: message.html }),
          signal: AbortSignal.timeout(15_000),
        });
        if (!res.ok) {
          const detail = await res.text().catch(() => "");
          throw new Error(`Resend rejected the message (HTTP ${res.status}) ${detail.slice(0, 200)}`);
        }
      },
    };
  }
  if (settings.provider === "smtp") {
    const s = settings;
    return {
      provider: "smtp",
      async send(message) {
        const transport = nodemailer.createTransport({
          host: s.host,
          port: s.port,
          secure: s.secure,
          auth: s.user ? { user: s.user, pass: s.password ? open(s.password, SMTP_CONTEXT) : "" } : undefined,
          connectionTimeout: 15_000,
        });
        await transport.sendMail({ from: s.from, to: message.to, subject: message.subject, text: message.text, html: message.html });
      },
    };
  }
  return null;
}
