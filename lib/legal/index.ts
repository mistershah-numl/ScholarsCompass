import { z } from "zod";
import { PROVIDER_INFO, type KeyProvider } from "@/lib/ai/constants";
import { parseAiSettings } from "@/lib/ai/settings";
import type { AppSettings } from "@/lib/settings";

/**
 * Privacy and terms pages (BP §9). The factual parts are generated from live settings,
 * so they stay true when the owner changes things; the owner adds their own text on top.
 */
export const legalSchema = z.object({
  operatorName: z.string().trim().max(160).default(""),
  contactEmail: z.string().trim().max(254).refine((v) => v === "" || z.string().email().safeParse(v).success, "Enter a valid email").default(""),
  jurisdiction: z.string().trim().max(160).default(""),
  privacyExtra: z.string().max(20_000).default(""),
  termsExtra: z.string().max(20_000).default(""),
});
export type LegalSettings = z.infer<typeof legalSchema>;

export function parseLegal(value: unknown): LegalSettings {
  const parsed = legalSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : legalSchema.parse({});
}

export type LegalFacts = {
  aiProviders: KeyProvider[];
  storageConfigured: boolean;
  emailConfigured: boolean;
  googleSignIn: boolean;
  turnstile: boolean;
};

const list = (items: string[]) => (items.length ? items.join(", ") : "none configured yet");

export function privacyMarkdown(settings: AppSettings, facts: LegalFacts, updated: string): string {
  const ai = parseAiSettings(settings.ai);
  const legal = parseLegal(settings.legal);
  const operator = legal.operatorName || `the operator of ${settings.siteName}`;
  const contact = legal.contactEmail || settings.supportEmail;
  const providers = facts.aiProviders.map((p) => PROVIDER_INFO[p].label);
  return `_Last updated: ${updated}. Parts of this page are generated from this site's current settings, so they always describe how it is actually configured._

## Who runs this site
${settings.siteName} is run by ${operator}.${contact ? ` Contact: ${contact}.` : ""}${legal.jurisdiction ? ` Jurisdiction: ${legal.jurisdiction}.` : ""}

## What we store
- **Account:** your name, email, a hash of your password (never the password itself), two-factor settings, and your active sessions (IP address, browser and last activity).
- **Profile:** what you enter during onboarding and in your profile (education, test scores, goals, skills, experience, publications, links).
- **Your work:** opportunities and professors you save, statuses, notes, drafts, documents and CVs you upload or generate.
- **API keys you add:** encrypted with AES-256-GCM. Only the last 4 characters are ever shown.
- **Activity records:** an audit log of security-relevant actions (sign-ins, settings changes, administrator actions).
- **Imported mail (only if you connect a mailbox):** read-only access tokens (encrypted), and from your sent mail only the emails to university addresses that match your scan keywords, with the replies in those threads: recipient, subject, body without signatures, dates and the detected outcome. ${settings.adminMailVisibility ? "On this site, administrators can view imported mail from mailboxes connected while this setting is on; each view is recorded." : "Administrators cannot view it."} You can disconnect and delete it in Settings, Mailboxes.
- **Files** are stored in ${facts.storageConfigured ? "private object storage and are only reachable through short-lived links" : "object storage once it is configured (it isn't yet, so no files are stored)"}.

## AI processing
When you use an AI feature, the content you submit (and the parts of your profile or documents the feature needs) is sent to the AI provider that handles the request. Providers configured on this site: **${list(providers)}**. If you add your own API key, requests made with it go to that provider under your account with them.

- Usage metadata (feature, model, token counts, estimated cost, timing, success or failure) is always recorded.
- Full prompts and responses are **${ai.storePromptBodies ? `stored for ${ai.logRetentionDays} days` : "not stored"}**.

## Can administrators see my API keys?
**${ai.allowAdminKeyReveal ? "Yes." : "No."}** ${
    ai.allowAdminKeyReveal
      ? "The owner has allowed administrators to view stored keys. Each view needs the administrator's password, a two-factor code and a written reason, is recorded permanently, and appears in your key access history. You are asked to confirm this before you save a key."
      : "Administrators see only the provider, label, last 4 characters and status of your keys. If the owner ever changes this, you are notified and your keys are flagged until you acknowledge it."
  }

## What administrators can see
Administrators of this site can see your account, profile, saved items, AI usage and sessions to run and support the service. Their actions on your account are recorded in the audit log.

## Third parties
- AI providers listed above, only when you use AI features.
${facts.emailConfigured ? "- An email delivery provider, to send password resets and notifications.\n" : ""}${facts.googleSignIn ? "- Google, if you choose to sign in with Google or connect Gmail.\n" : ""}${settings.microsoftClientId ? "- Microsoft, if you choose to connect an Outlook mailbox.\n" : ""}${facts.turnstile ? "- Cloudflare Turnstile, to block automated sign-ups.\n" : ""}- Nothing is sold or used for advertising.

## Your choices and rights
- Edit your profile at any time.
- **Export your data** from Settings, Data and privacy.
- **Delete your account** from the same page. It removes your profile, keys, files and history permanently. Security audit records and payment records may be kept as required, without your profile data.

${legal.privacyExtra ? `## Additional information\n${legal.privacyExtra}\n` : ""}`;
}

export function termsMarkdown(settings: AppSettings, updated: string): string {
  const legal = parseLegal(settings.legal);
  const operator = legal.operatorName || `the operator of ${settings.siteName}`;
  return `_Last updated: ${updated}._

## The service
${settings.siteName} helps you find academic opportunities and supervisors, track applications and outreach, and prepare application documents. It is provided by ${operator}.

## Your account
- Keep your password and two-factor device safe. You are responsible for activity on your account.
- Give accurate information. Don't use the service to send spam or to harass anyone.

## AI output
AI suggestions can be wrong. Discovery results show their sources so you can check them. Always confirm deadlines, eligibility and contact details on the official page before you act. Documents and emails generated for you are drafts: you decide what to send.

## Your content
You own what you upload and write. You allow the service to store and process it to provide the features you use, including sending it to AI providers when you use AI features.

## Your API keys
If you add your own provider keys, requests you make with them are billed by that provider to you. Set spend caps on your keys.

## Availability
The service is provided as is. Features may be unavailable when providers fail or limits are reached. The operator may suspend accounts that break these terms.

## Ending
You can delete your account at any time from Settings.
${legal.jurisdiction ? `\n## Governing law\nThese terms are governed by the laws of ${legal.jurisdiction}.\n` : ""}${legal.termsExtra ? `\n## Additional terms\n${legal.termsExtra}\n` : ""}`;
}
