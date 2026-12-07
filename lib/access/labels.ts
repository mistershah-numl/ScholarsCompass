import type { AccessMode, FeatureFlag } from "@/lib/constants";

export const ACCESS_MODE_LABELS: Record<AccessMode, { title: string; description: string }> = {
  private: {
    title: "Private",
    description: "Only you and administrators can sign in. Nobody can register. Best for personal use.",
  },
  invite_only: {
    title: "Invite-only",
    description: "People join through invite links that administrators create.",
  },
  allowlist: {
    title: "Allowlist",
    description: "People whose email or domain is on your allowlist (for example *.uqac.ca) can register and sign in.",
  },
  public: {
    title: "Public",
    description: "Anyone can create an account. You can add a Cloudflare Turnstile check against bots.",
  },
};

export const FEATURE_LABELS: Record<FeatureFlag, string> = {
  discovery: "Opportunity discovery",
  professor_finding: "Professor finding",
  mailbox_import: "Mailbox import (Gmail, Outlook)",
  coach: "AI Coach",
  contextual_chat: "Contextual chat",
  chat_web_lookup: "Web lookup in chat",
  cv_tailoring: "CV tailoring",
  ocr: "Document OCR",
  payments: "Plans and payments",
  auto_recommendations: "Auto-recommendations",
};
