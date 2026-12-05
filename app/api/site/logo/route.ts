import { getSettings } from "@/lib/settings";
import { getObject, isStorageConfigured } from "@/lib/storage";

/** The site logo is public branding; served from private storage through the app. */
export async function GET() {
  const settings = await getSettings();
  if (!settings.logoKey || !isStorageConfigured()) return new Response("Not found", { status: 404 });
  const object = await getObject(settings.logoKey);
  if (!object) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(object.body), {
    headers: {
      "content-type": object.contentType ?? "application/octet-stream",
      // URLs carry ?v=<settings version>, so a long cache is safe.
      "cache-control": "public, max-age=86400, immutable",
      "content-security-policy": "default-src 'none'; sandbox",
    },
  });
}
