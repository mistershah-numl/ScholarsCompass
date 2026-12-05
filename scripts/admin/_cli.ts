import "dotenv/config";
import { closeDb } from "@/lib/db";

/** Shared runner for CLI escape hatches: clear errors, always close the pool. */
export const CLI_ACTOR = { id: null, email: null, role: "cli" } as const;

export async function runCli(usage: string, fn: (args: string[]) => Promise<void>): Promise<void> {
  const args = process.argv.slice(2);
  try {
    await fn(args);
  } catch (error) {
    if (error instanceof UsageError) {
      console.error(`${error.message}\nUsage: ${usage}`);
    } else {
      console.error(error instanceof Error ? error.message : String(error));
    }
    process.exitCode = 1;
  } finally {
    await closeDb();
  }
}

export class UsageError extends Error {}

export function requireArg(args: string[], index: number, name: string): string {
  const value = args[index]?.trim();
  if (!value) throw new UsageError(`Missing ${name}.`);
  return value;
}
