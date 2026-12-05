import { customType } from "drizzle-orm/pg-core";

/** Case-insensitive text (Postgres `citext` extension). Used for emails. */
export const citext = customType<{ data: string }>({
  dataType() {
    return "citext";
  },
});

/** AES-256-GCM sealed value, see lib/crypto/secretbox.ts. Stored as jsonb. */
export type SealedValue = { v: number; iv: string; tag: string; ct: string };
