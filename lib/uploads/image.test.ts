import { describe, expect, it } from "vitest";
import { detectImageType } from "./image";

const bytes = (...b: number[]) => new Uint8Array([...b, ...new Array(16).fill(0)]);

describe("detectImageType", () => {
  it("detects by magic bytes", () => {
    expect(detectImageType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe("image/png");
    expect(detectImageType(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe("image/jpeg");
    const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, ...Buffer.from("WEBPVP8 ")]);
    expect(detectImageType(webp)).toBe("image/webp");
  });
  it("refuses SVG, RIFF non-WebP and text", () => {
    expect(detectImageType(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>"))).toBeNull();
    expect(detectImageType(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, ...Buffer.from("WAVE")]))).toBeNull();
    expect(detectImageType(new Uint8Array())).toBeNull();
  });
});
