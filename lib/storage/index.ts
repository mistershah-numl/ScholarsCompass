import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  ListObjectsV2Command,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getEnv } from "@/lib/env";

/**
 * S3-compatible object storage (Cloudflare R2, AWS S3, MinIO). Buckets are
 * private; files are served through the app or via short-lived signed URLs.
 * Files never go into the database (BP §1A).
 */
export const MAX_SIGNED_URL_SECONDS = 300;

let client: S3Client | undefined;

export function isStorageConfigured(): boolean {
  const env = getEnv();
  return Boolean(env.S3_BUCKET && env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY);
}

function s3(): { client: S3Client; bucket: string } {
  const env = getEnv();
  if (!isStorageConfigured()) throw new StorageNotConfiguredError();
  client ??= new S3Client({
    region: env.S3_REGION || "auto",
    endpoint: env.S3_ENDPOINT,
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
    credentials: { accessKeyId: env.S3_ACCESS_KEY_ID!, secretAccessKey: env.S3_SECRET_ACCESS_KEY! },
  });
  return { client, bucket: env.S3_BUCKET! };
}

export class StorageNotConfiguredError extends Error {
  constructor() {
    super("File storage is not configured on this instance.");
    this.name = "StorageNotConfiguredError";
  }
}

export async function putObject(key: string, body: Uint8Array, contentType: string): Promise<void> {
  const { client, bucket } = s3();
  await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType }));
}

export async function getObject(key: string): Promise<{ body: Uint8Array; contentType: string | undefined } | null> {
  const { client, bucket } = s3();
  try {
    const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    if (!res.Body) return null;
    return { body: await res.Body.transformToByteArray(), contentType: res.ContentType };
  } catch (error) {
    if ((error as { name?: string }).name === "NoSuchKey") return null;
    throw error;
  }
}

export async function deleteObject(key: string): Promise<void> {
  const { client, bucket } = s3();
  await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
}

/** Delete every object under a prefix (e.g. `${userId}/` on account deletion). Returns the count. */
export async function deletePrefix(prefix: string): Promise<number> {
  if (!prefix.endsWith("/") || prefix.length < 3) throw new Error("Refusing to delete an unsafe prefix.");
  const { client, bucket } = s3();
  let deleted = 0;
  let token: string | undefined;
  do {
    const page = await client.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token }));
    const keys = (page.Contents ?? []).map((o) => ({ Key: o.Key! }));
    if (keys.length) {
      await client.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: keys, Quiet: true } }));
      deleted += keys.length;
    }
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
  return deleted;
}

export async function signedGetUrl(key: string, seconds = MAX_SIGNED_URL_SECONDS, downloadName?: string): Promise<string> {
  const { client, bucket } = s3();
  const disposition = downloadName ? `attachment; filename*=UTF-8''${encodeURIComponent(downloadName)}` : undefined;
  return getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: key, ResponseContentDisposition: disposition }), {
    expiresIn: Math.min(seconds, MAX_SIGNED_URL_SECONDS),
  });
}

export type ServiceHealth = { status: "ok" | "error" | "not_configured"; message: string; latencyMs?: number };

export async function checkStorage(): Promise<ServiceHealth> {
  if (!isStorageConfigured()) {
    return { status: "not_configured", message: "No S3-compatible bucket is configured (S3_* variables)." };
  }
  const started = Date.now();
  try {
    const { client, bucket } = s3();
    const signal = () => ({ abortSignal: AbortSignal.timeout(8000) });
    await client.send(new HeadBucketCommand({ Bucket: bucket }), signal());
    // Reaching the bucket is not enough: a read-only key passes HeadBucket but cannot upload.
    const probe = `healthcheck/probe-${Date.now()}`;
    await client.send(new PutObjectCommand({ Bucket: bucket, Key: probe, Body: "ok", ContentType: "text/plain" }), signal());
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: probe }), signal());
    return { status: "ok", message: `Bucket "${bucket}" is reachable and writable.`, latencyMs: Date.now() - started };
  } catch (error) {
    const name = (error as { name?: string }).name ?? "Error";
    const hint =
      name === "NotFound" || name === "NoSuchBucket"
        ? "the bucket does not exist"
        : name === "AccessDenied"
          ? "the key cannot write to the bucket (it needs read and write permission)"
          : name === "Forbidden" || name === "InvalidAccessKeyId" || name === "SignatureDoesNotMatch"
            ? "the credentials were rejected"
            : "the endpoint did not respond";
    return { status: "error", message: `Storage check failed: ${hint}.`, latencyMs: Date.now() - started };
  }
}
