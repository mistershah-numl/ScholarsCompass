import pino from "pino";
import { scrubSecrets, scrubString } from "@/lib/security/redact";

/**
 * Structured logger. Every log object and message passes through the secret
 * scrubber, so a key accidentally passed to a log call never reaches output.
 */
export const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  base: { app: "scholar-compass" },
  formatters: {
    log: (object) => scrubSecrets(object),
  },
  hooks: {
    logMethod(args, method) {
      const scrubbed = args.map((arg) => (typeof arg === "string" ? scrubString(arg) : arg));
      return method.apply(this, scrubbed as Parameters<typeof method>);
    },
  },
  serializers: {
    err: (err: Error) => pino.stdSerializers.err(scrubSecrets(err)),
  },
});

export function childLogger(bindings: Record<string, unknown>) {
  return logger.child(scrubSecrets(bindings));
}
