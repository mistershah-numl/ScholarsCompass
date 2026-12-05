/**
 * Image validation by magic bytes, never by the browser-supplied MIME type
 * (BP §8.7). SVG is refused: it can carry script.
 */
export const IMAGE_TYPES = {
  "image/png": { ext: "png", magic: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  "image/jpeg": { ext: "jpg", magic: [0xff, 0xd8, 0xff] },
  "image/webp": { ext: "webp", magic: [0x52, 0x49, 0x46, 0x46] },
} as const;

export type ImageType = keyof typeof IMAGE_TYPES;

export function detectImageType(bytes: Uint8Array): ImageType | null {
  for (const [type, { magic }] of Object.entries(IMAGE_TYPES) as [ImageType, (typeof IMAGE_TYPES)[ImageType]][]) {
    if (magic.every((b, i) => bytes[i] === b)) {
      if (type === "image/webp") {
        const tag = String.fromCharCode(...bytes.slice(8, 12));
        if (tag !== "WEBP") continue;
      }
      return type;
    }
  }
  return null;
}
