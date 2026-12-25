// @vitest-environment node
import { describe, expect, it } from "vitest";

import { SKY_CONSTELLATIONS, SKY_SEGMENTS, SKY_STARS } from "../sky/catalogue";
import {
  constellationsInView,
  createPlaced,
  placeSky,
  prepareSky,
  skyFrame,
} from "../sky/sky";
import type { SkyView } from "../types";
import { createSkyField } from "./sky-field";

const catalogue = {
  stars: SKY_STARS,
  segments: SKY_SEGMENTS,
  constellations: SKY_CONSTELLATIONS,
};
const AT = Date.parse("2026-01-15T16:00:00Z");
const FRAME = skyFrame(1280, 800);

/** A constellation wholly in view with three lines or more. */
function wholeFigure(): { index: number; first: number } {
  const sky = prepareSky(catalogue, AT);
  const placed = createPlaced(sky.count);
  placeSky(sky, AT, FRAME, { turn: 0, tilt: 0 }, placed);
  const figure = constellationsInView(sky, placed).find(
    (view) => view.whole && view.segments.length >= 3,
  );
  const first = (figure?.segments ?? []).find(
    (segment) => sky.segments[segment * 4 + 3] === 0,
  );
  if (figure === undefined || first === undefined) {
    throw new Error("no whole constellation is in view");
  }
  return { index: figure.index, first };
}

/** The line's second texel for a pointer's reveal and a trace. */
function lineTexel(
  segment: number,
  reveal: Record<number, number>,
  trace: SkyView["trace"],
): number[] {
  const field = createSkyField(catalogue, AT);
  const shown = SKY_CONSTELLATIONS.map((_, index) => reveal[index] ?? 0);
  field.update(
    { at: AT, turn: 0, tilt: 0, horizon: null, reveal: shown, trace },
    FRAME,
    (x, y) => ({ x, y }),
  );
  const data = field.segments.image.data as Float32Array;
  const texel = [...data.slice(segment * 8 + 4, segment * 8 + 8)];
  field.dispose();
  return texel;
}

describe("the contact sky's constellation lines", () => {
  const { index, first } = wholeFigure();
  const letter = { constellation: index, done: 0, partial: 1 / 3, flash: 0 };

  it("REQ-SCR-08 a line the pointer already shows takes the traced light only as far as the letters have drawn it", () => {
    const [up, light, shown, traced] = lineTexel(first, { [index]: 1 }, letter);
    expect(up).toBe(1);
    expect(light).toBeCloseTo(2.4, 5);
    // The pointer shows all of it; the first of three letters, a third.
    expect(shown).toBe(1);
    expect(traced).toBeCloseTo(1 / 3, 5);
  });

  it("REQ-SCR-08 a line away from the pointer shows only its traced part, and one no word traces none", () => {
    const [, light, shown, traced] = lineTexel(first, {}, letter);
    expect(light).toBeCloseTo(2.4, 5);
    expect(shown).toBe(0);
    expect(traced).toBeCloseTo(1 / 3, 5);

    const [, , pointed, untraced] = lineTexel(first, { [index]: 1 }, null);
    expect(pointed).toBe(1);
    expect(untraced).toBe(0);
  });
});
