import { describe, expect, it } from "vitest";

import { PASSES } from "@/engine/story";

import { stripPlaces } from "./pass-strips";

/** A strip's place in px, in a frame this wide, as the browser works it out. */
function inPx(length: string, frame: number): number {
  const plain = length
    .replaceAll("calc", "")
    .replaceAll("max(", "Math.max(")
    .replace(/([\d.]+)cqw/g, (_, share) => `(${share}*${frame / 100})`)
    .replaceAll("px", "");
  return Number(new Function(`return ${plain}`)());
}

function placesIn(frame: number, open: number | null) {
  return stripPlaces(open).map(({ at, width }) => ({
    at: inPx(at, frame),
    width: inPx(width, frame),
  }));
}

describe("the strips' places in the frame", () => {
  it.each([288, 343, 496, 560])(
    "REQ-ENG-09 in a frame of %i px the five strips fill it edge to edge, in the frame's order, open or not",
    (frame) => {
      for (const open of [null, ...PASSES.keys()]) {
        const places = placesIn(frame, open);
        expect(places).toHaveLength(PASSES.length);
        let edge = 0;
        for (const { at, width } of places) {
          expect(at).toBeCloseTo(edge, 1);
          expect(width).toBeGreaterThan(0);
          edge = at + width;
        }
        expect(edge).toBeCloseTo(frame, 1);
      }
    },
  );

  it("REQ-A11Y-01 no strip is ever narrower than a finger's 44 px, down to the frame of a 320 px screen", () => {
    for (const frame of [288, 343, 560]) {
      for (const open of [null, ...PASSES.keys()]) {
        for (const { width } of placesIn(frame, open)) {
          expect(width).toBeGreaterThanOrEqual(44);
        }
      }
    }
  });

  it("REQ-ENG-09 the open strip takes all the room the others leave", () => {
    for (const open of PASSES.keys()) {
      const places = placesIn(343, open);
      expect(places[open]?.width).toBeCloseTo(343 - 4 * 44, 6);
      places.forEach(({ width }, index) => {
        if (index !== open) expect(width).toBe(44);
      });
    }
  });
});
