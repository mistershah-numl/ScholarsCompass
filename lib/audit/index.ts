import { db, type Database } from "@/lib/db";
import { auditEvents } from "@/lib/db/schema";
import { scrubSecrets } from "@/lib/security/redact";

export type AuditActor = { id: string | null; email?: string | null; role?: string | null };

export type AuditInput = {
  actor: AuditActor | null;
  action: string;
  targetType?: string;
  targetId?: string;
  diff?: unknown;
  ip?: string | null;
  userAgent?: string | null;
};

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** Append one immutable audit event. Secrets in `diff` are redacted before storage. */
export async function recordAudit(input: AuditInput, tx?: Tx): Promise<void> {
  await (tx ?? db).insert(auditEvents).values({
    actorId: input.actor?.id ?? null,
    actorEmail: input.actor?.email ?? null,
    actorRole: input.actor?.role ?? (input.actor ? "user" : null),
    action: input.action,
    targetType: input.targetType ?? null,
    targetId: input.targetId ?? null,
    diff: input.diff === undefined ? null : scrubSecrets(input.diff),
    ip: input.ip ?? null,
    userAgent: input.userAgent ?? null,
  });
}

/** Before/after diff of changed keys only. */
export function changedFields<T extends Record<string, unknown>>(before: T, after: Partial<T>) {
  const out: Record<string, { from: unknown; to: unknown }> = {};
  for (const [key, value] of Object.entries(after)) {
    if (JSON.stringify(before[key]) !== JSON.stringify(value)) out[key] = { from: before[key], to: value };
  }
  return out;
}
