import { afterEach, describe, expect, test, vi } from "vitest";

import { fitLine, TITLE_STEP_PX } from "./carry";
import { sampleTitle } from "./carry-title";

const TITLE = {
  lines: [
    {
      text: "Coup Online",
      stage: { x: 0, y: 0.5, halfWidth: 0.2, halfHeight: 0.1 },
    },
  ],
  font: "700 48px sans-serif",
};

const METRICS = { fontBoundingBoxAscent: 40, fontBoundingBoxDescent: 10 };

/** What the context was asked to draw, with the font it had at the time. */
type Drawn = { text: string; at: number[]; font: string; matrix: number[] };

/** A 2D context whose pixels are all lit, or whose reading is what it is told. */
function fakeContext(
  read: (width: number, height: number) => { data: Uint8ClampedArray } = (
    width,
    height,
  ) => ({ data: new Uint8ClampedArray(width * height * 4).fill(255) }),
) {
  const drawn: Drawn[] = [];
  let matrix: number[] = [];
  return {
    drawn,
    font: "10px sans-serif",
    measureText: () => ({ width: 100, ...METRICS }),
    setTransform: (...next: number[]) => {
      matrix = next;
    },
    fillText(text: string, ...at: number[]) {
      drawn.push({ text, at, font: this.font, matrix });
    },
    getImageData: (_x: number, _y: number, width: number, height: number) =>
      read(width, height),
  };
}

function withContext(context: unknown) {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () => context as never,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the title drawn for a re-form", () => {
  test("REQ-MOT-02 every point lies in its line's box, one for each step", () => {
    withContext(fakeContext());
    const points = sampleTitle(document, TITLE, 1000, 500);
    // The line's box is 200 by 50 px from 400, 100.
    expect(points).toHaveLength(
      2 * Math.floor(200 / TITLE_STEP_PX) * Math.floor(50 / TITLE_STEP_PX),
    );
    for (let at = 0; at < points.length; at += 2) {
      expect(points[at]).toBeGreaterThanOrEqual(400);
      expect(points[at]).toBeLessThanOrEqual(600);
      expect(points[at + 1]).toBeGreaterThanOrEqual(100);
      expect(points[at + 1]).toBeLessThanOrEqual(150);
    }
  });

  test("REQ-MOT-02 each line is drawn in the page's own font, fitted to its box", () => {
    const context = fakeContext();
    withContext(context);
    sampleTitle(document, TITLE, 1000, 500);
    const { scale, x, baseline } = fitLine(
      { advance: 100, ascent: 40, descent: 10 },
      { width: 200, height: 50 },
    );
    expect(context.drawn).toEqual([
      {
        text: "Coup Online",
        at: [0, 0],
        font: TITLE.font,
        matrix: [scale, 0, 0, scale, x, baseline],
      },
    ]);
  });

  test.each([
    ["no 2D canvas", () => withContext(null)],
    [
      "a browser that will not let the canvas be read",
      () =>
        withContext(
          fakeContext(() => {
            throw new DOMException("Blocked", "SecurityError");
          }),
        ),
    ],
    [
      "a canvas read as nothing",
      () => withContext(fakeContext(() => undefined as never)),
    ],
  ])(
    "REQ-MOT-02 REQ-ENG-08 %s gives no points and throws nothing, so the tier stays",
    (_, prepare) => {
      prepare();
      expect(sampleTitle(document, TITLE, 1000, 500)).toEqual([]);
    },
  );
});
