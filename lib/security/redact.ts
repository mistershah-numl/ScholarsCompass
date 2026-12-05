/**
 * Secret scrubbing for logs and error reports (§4.2, §8.11).
 *
 * Two layers:
 *  1. Field-name based: values under sensitive keys are replaced entirely.
 *  2. Pattern based: anything that *looks* like a provider key or bearer token
 *     inside any string is masked, wherever it appears.
 */

export const REDACTED = "[REDACTED]";

const SENSITIVE_KEY =
  /^(pass(word)?|secret|token|api[-_]?key|apikey|key|authorization|cookie|set-cookie|ciphertext|auth[-_]?tag|iv|totp|otp|refresh[-_]?token|access[-_]?token|client[-_]?secret|private[-_]?key|plaintext|setup[-_]?token)$/i;

const SECRET_PATTERNS: RegExp[] = [
  /sk-ant-[A-Za-z0-9_-]{10,}/g, // Anthropic
  /sk-(proj-|or-v1-|or-)?[A-Za-z0-9_-]{16,}/g, // OpenAI / OpenRouter
  /AIza[0-9A-Za-z_-]{30,}/g, // Google
  /gsk_[A-Za-z0-9]{20,}/g, // Groq
  /tvly-[A-Za-z0-9_-]{16,}/g, // Tavily
  /ya29\.[0-9A-Za-z_-]{20,}/g, // Google OAuth access tokens
  /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, // JWTs
  /(?<=bearer\s+)[A-Za-z0-9._~+/-]{16,}=*/gi, // Authorization: Bearer <token>
  /(?<=postgres(?:ql)?:\/\/[^:\s/]+:)[^@\s]+(?=@)/g, // password inside a DB URL
];

export function scrubString(input: string): string {
  let out = input;
  for (const pattern of SECRET_PATTERNS) {
    out = out.replace(pattern, REDACTED);
  }
  return out;
}

export function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEY.test(key);
}

/** Deep-copies `value`, redacting sensitive fields and secret-shaped strings. */
export function scrubSecrets<T>(value: T, depth = 0): T {
  if (depth > 8) return value;
  if (typeof value === "string") return scrubString(value) as T;
  if (value === null || typeof value !== "object") return value;
  if (value instanceof Error) {
    const copy = new Error(scrubString(value.message));
    copy.name = value.name;
    copy.stack = value.stack ? scrubString(value.stack) : undefined;
    return copy as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => scrubSecrets(item, depth + 1)) as T;
  }
  if (value instanceof Date || Buffer.isBuffer(value)) return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = isSensitiveKey(k) && v !== null && v !== undefined ? REDACTED : scrubSecrets(v, depth + 1);
  }
  return out as T;
}
