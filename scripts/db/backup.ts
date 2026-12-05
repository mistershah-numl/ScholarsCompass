/**
 * pnpm db:backup — pg_dump the database (DIRECT_DATABASE_URL) and store the
 * gzipped dump in the storage bucket under backups/, or in ./backups when no
 * bucket is configured. Requires the `pg_dump` client (version >= the server's).
 *
 * Restore: gunzip -c backup.sql.gz | psql "$DIRECT_DATABASE_URL"
 * On Neon, prefer point-in-time restore from the console first.
 */
import "dotenv/config";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { isStorageConfigured, putObject } from "@/lib/storage";

async function dump(url: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn("pg_dump", ["--no-owner", "--no-privileges", "--format=plain", url], { stdio: ["ignore", "pipe", "pipe"] });
    const chunks: Buffer[] = [];
    let stderr = "";
    child.stdout.on("data", (c: Buffer) => chunks.push(c));
    child.stderr.on("data", (c: Buffer) => (stderr += c.toString()));
    child.on("error", (err: NodeJS.ErrnoException) =>
      reject(err.code === "ENOENT" ? new Error("pg_dump is not installed. Install the PostgreSQL 17 client tools.") : err),
    );
    child.on("close", (code) =>
      code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(`pg_dump failed: ${stderr.replace(/\/\/[^@\s]+@/g, "//[REDACTED]@").slice(0, 500)}`)),
    );
  });
}

async function main() {
  const url = process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!url) throw new Error("DIRECT_DATABASE_URL (or DATABASE_URL) must be set.");
  const started = Date.now();
  const gz = gzipSync(await dump(url));
  const name = `scholar-compass-${new Date().toISOString().replace(/[:.]/g, "-")}.sql.gz`;
  if (isStorageConfigured()) {
    await putObject(`backups/${name}`, gz, "application/gzip");
    console.log(`Backup stored in the bucket as backups/${name} (${(gz.length / 1024).toFixed(0)} KiB, ${Date.now() - started} ms).`);
  } else {
    await mkdir("backups", { recursive: true });
    await writeFile(join("backups", name), gz);
    console.log(`No bucket configured; backup written to backups/${name} (${(gz.length / 1024).toFixed(0)} KiB).`);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
