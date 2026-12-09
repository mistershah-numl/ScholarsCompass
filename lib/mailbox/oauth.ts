import "server-only";
import { Google, MicrosoftEntraId, OAuth2RequestError, type OAuth2Tokens } from "arctic";
import { eq } from "drizzle-orm";
import { GOOGLE_SECRET_CONTEXT } from "@/lib/auth/google";
import { open, seal } from "@/lib/crypto/secretbox";
import { db } from "@/lib/db";
import { mailboxConnections, type SealedValue } from "@/lib/db/schema";
import type { AppSettings } from "@/lib/settings";
import { MICROSOFT_SECRET_CONTEXT, type MailProvider } from "./constants";
import { MailAuthError } from "./providers";

/**
 * OAuth for mailbox import (BP §6A.3). Gmail reuses the Google client configured
 * for sign-in, with the read-only Gmail scope; Outlook uses a Microsoft Entra app.
 * Tokens are sealed with the master key, like API keys.
 */

export { MICROSOFT_SECRET_CONTEXT } from "./constants";
export const SCOPES: Record<MailProvider, string[]> = {
  gmail: ["openid", "email", "https://www.googleapis.com/auth/gmail.readonly"],
  outlook: ["openid", "email", "offline_access", "User.Read", "Mail.Read"],
};

export function providerConfigured(settings: AppSettings, provider: MailProvider): boolean {
  return provider === "gmail" ? Boolean(settings.googleClientId && settings.googleClientSecret) : Boolean(settings.microsoftClientId && settings.microsoftClientSecret);
}

export const callbackUrl = (origin: string, provider: MailProvider) => `${origin}/api/mailbox/callback/${provider}`;

export function oauthClient(settings: AppSettings, provider: MailProvider, origin: string): Google | MicrosoftEntraId {
  if (!providerConfigured(settings, provider)) throw new Error(`${provider} import is not configured.`);
  if (provider === "gmail") return new Google(settings.googleClientId!, open(settings.googleClientSecret!, GOOGLE_SECRET_CONTEXT), callbackUrl(origin, provider));
  return new MicrosoftEntraId(settings.microsoftTenant || "common", settings.microsoftClientId!, open(settings.microsoftClientSecret!, MICROSOFT_SECRET_CONTEXT), callbackUrl(origin, provider));
}

export type StoredTokens = { accessToken: string; refreshToken: string | null; expiresAt: string };
const tokenContext = (userId: string) => `mailbox:tokens:${userId}`;

export function sealTokens(userId: string, t: OAuth2Tokens, previousRefresh: string | null = null): SealedValue {
  const stored: StoredTokens = {
    accessToken: t.accessToken(),
    refreshToken: t.hasRefreshToken() ? t.refreshToken() : previousRefresh,
    expiresAt: (() => {
      try {
        return t.accessTokenExpiresAt().toISOString();
      } catch {
        return new Date(Date.now() + 50 * 60 * 1000).toISOString();
      }
    })(),
  };
  return seal(JSON.stringify(stored), tokenContext(userId));
}

export function openTokens(userId: string, sealed: SealedValue): StoredTokens {
  return JSON.parse(open(sealed, tokenContext(userId))) as StoredTokens;
}

type Connection = typeof mailboxConnections.$inferSelect;

/** A fresh access token for a connection, refreshing (and re-sealing) it when it is about to expire. */
export function tokenSource(conn: Connection, settings: AppSettings): () => Promise<string> {
  let cached: StoredTokens | null = null;
  return async () => {
    cached ??= openTokens(conn.userId, conn.tokens);
    if (new Date(cached.expiresAt).getTime() - Date.now() > 60_000) return cached.accessToken;
    if (!cached.refreshToken) throw await markBroken(conn.id, "Access expired. Reconnect this mailbox.");
    try {
      const client = oauthClient(settings, conn.provider, process.env.APP_URL?.replace(/\/$/, "") ?? "http://localhost:3000");
      const t = client instanceof Google ? await client.refreshAccessToken(cached.refreshToken) : await client.refreshAccessToken(cached.refreshToken, SCOPES.outlook);
      const sealed = sealTokens(conn.userId, t, cached.refreshToken);
      await db.update(mailboxConnections).set({ tokens: sealed, updatedAt: new Date() }).where(eq(mailboxConnections.id, conn.id));
      cached = openTokens(conn.userId, sealed);
      return cached.accessToken;
    } catch (error) {
      if (error instanceof OAuth2RequestError) throw await markBroken(conn.id, "Access was revoked or expired. Reconnect this mailbox.");
      throw error;
    }
  };
}

export async function markBroken(connectionId: string, message: string): Promise<MailAuthError> {
  await db.update(mailboxConnections).set({ status: "error", lastError: message, updatedAt: new Date() }).where(eq(mailboxConnections.id, connectionId));
  return new MailAuthError(message);
}

/** Best-effort revocation at the provider when the user disconnects (Google only has an endpoint for it). */
export async function revokeAtProvider(conn: Connection, settings: AppSettings): Promise<void> {
  if (conn.provider !== "gmail" || !providerConfigured(settings, "gmail")) return;
  try {
    const t = openTokens(conn.userId, conn.tokens);
    const client = oauthClient(settings, "gmail", process.env.APP_URL?.replace(/\/$/, "") ?? "http://localhost:3000") as Google;
    await client.revokeToken(t.refreshToken ?? t.accessToken);
  } catch {
    /* the user can also remove access in their Google account */
  }
}

/** What a disconnected connection keeps in place of its tokens: nothing usable. */
export function wipedTokens(userId: string): SealedValue {
  const stored: StoredTokens = { accessToken: "", refreshToken: null, expiresAt: new Date(0).toISOString() };
  return seal(JSON.stringify(stored), tokenContext(userId));
}
