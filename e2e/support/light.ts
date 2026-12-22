import type { Page } from "@playwright/test";

import { FIELD } from "./tiers";

/** A box in CSS pixels of the viewport. */
export type LightBox = { x: number; y: number; width: number; height: number };

export type Light = {
  /** Luminance above the frame's darkest pixel, summed over the frame. */
  total: number;
  /** The same, summed inside each box. */
  inside: number[];
  /** The same inside any of the boxes, each pixel once. */
  union: number;
};

// Everything on the page but the field's canvas is hidden for the capture,
// the veil too, so the light measured is the field's own and not the page's
// text over it. Visibility leaves every box where it is.
const FIELD_ONLY = `
  body * { visibility: hidden !important; }
  ${FIELD}, ${FIELD} * { visibility: visible !important; }
  ${FIELD} [data-part="veil"] { visibility: hidden !important; }
`;

/** A box grown by a margin on every side. */
export function grown(box: LightBox, margin: number): LightBox {
  return {
    x: box.x - margin,
    y: box.y - margin,
    width: box.width + 2 * margin,
    height: box.height + 2 * margin,
  };
}

/** The share of the light inside the box at an index, 0 when there is none. */
export function shareIn(light: Light, index: number): number {
  return light.total > 0 ? (light.inside[index] ?? 0) / light.total : 0;
}

/**
 * Captures the viewport with only the field showing and measures its light
 * in each box: luminance above the darkest pixel, decoded in the page, as
 * e2e/gpu/carry.spec.ts measures the development page.
 */
export async function fieldLight(
  page: Page,
  boxes: readonly LightBox[],
): Promise<Light> {
  const style = await page.addStyleTag({ content: FIELD_ONLY });
  let png: Buffer;
  try {
    png = await page.screenshot({ animations: "allow" });
  } finally {
    await style.evaluate((element) => (element as Element).remove());
  }
  const cssWidth = await page.evaluate(() => window.innerWidth);
  return page.evaluate(
    async ({ data, wide, regions }) => {
      const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
      const bitmap = await createImageBitmap(
        new Blob([bytes], { type: "image/png" }),
      );
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext("2d");
      if (context === null) throw new Error("No 2D context to decode with");
      context.drawImage(bitmap, 0, 0);
      const { width, height } = bitmap;
      const scale = width / wide;
      const pixels = context.getImageData(0, 0, width, height).data;
      const linear = (channel: number) => {
        const value = channel / 255;
        return value <= 0.04045
          ? value / 12.92
          : ((value + 0.055) / 1.055) ** 2.4;
      };
      const luminance = (at: number) =>
        0.2126 * linear(pixels[at] ?? 0) +
        0.7152 * linear(pixels[at + 1] ?? 0) +
        0.0722 * linear(pixels[at + 2] ?? 0);
      let floor = Infinity;
      for (let at = 0; at < pixels.length; at += 4) {
        floor = Math.min(floor, luminance(at));
      }
      const scaled = regions.map((box) => ({
        x0: box.x * scale,
        y0: box.y * scale,
        x1: (box.x + box.width) * scale,
        y1: (box.y + box.height) * scale,
      }));
      let total = 0;
      let union = 0;
      const inside = scaled.map(() => 0);
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const light = Math.max(luminance((y * width + x) * 4) - floor, 0);
          if (light === 0) continue;
          total += light;
          let within = false;
          for (const [index, box] of scaled.entries()) {
            if (x >= box.x0 && x < box.x1 && y >= box.y0 && y < box.y1) {
              inside[index] = (inside[index] ?? 0) + light;
              within = true;
            }
          }
          if (within) union += light;
        }
      }
      return { total, inside, union };
    },
    { data: png.toString("base64"), wide: cssWidth, regions: [...boxes] },
  );
}
