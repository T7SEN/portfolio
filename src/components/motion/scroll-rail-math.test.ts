import { describe, expect, it } from "vitest";

import {
  canScroll,
  currentParts,
  fillsScreen,
  markY,
  maxScroll,
  RAIL_LABEL_GAP_PX,
  RAIL_MIN_THUMB_PX,
  readingLine,
  scrollForThumb,
  spreadLabels,
  thumbHeight,
  thumbTop,
  toneAt,
  type RailPage,
} from "./scroll-rail-math";

const PAGE: RailPage = {
  scrollY: 0,
  viewHeight: 900,
  pageHeight: 9_000,
  trackHeight: 768,
};

const at = (scrollY: number, page: RailPage = PAGE): RailPage => ({
  ...page,
  scrollY,
});

describe("scroll rail numbers", () => {
  it("REQ-MOT-08 the rail shows only on a page taller than the screen", () => {
    expect(maxScroll(PAGE)).toBe(8_100);
    expect(canScroll(PAGE)).toBe(true);
    expect(canScroll({ ...PAGE, pageHeight: 900 })).toBe(false);
    expect(canScroll({ ...PAGE, pageHeight: 700 })).toBe(false);
    expect(canScroll({ ...PAGE, trackHeight: 0 })).toBe(false);
  });

  it("REQ-MOT-08 the thumb is the screen's share of the page, never under its least nor over the track", () => {
    expect(thumbHeight(PAGE)).toBeCloseTo(76.8);
    expect(thumbHeight({ ...PAGE, pageHeight: 90_000 })).toBe(
      RAIL_MIN_THUMB_PX,
    );
    expect(thumbHeight({ ...PAGE, pageHeight: 800 })).toBe(768);
    expect(thumbHeight({ ...PAGE, trackHeight: 20 })).toBe(20);
  });

  it("REQ-MOT-08 the thumb runs from the track's top to its foot as the page scrolls, and a drag is its inverse", () => {
    const thumb = thumbHeight(PAGE);
    expect(thumbTop(at(0), thumb)).toBe(0);
    expect(thumbTop(at(8_100), thumb) + thumb).toBeCloseTo(768);
    expect(thumbTop(at(4_050), thumb)).toBeCloseTo((768 - thumb) / 2);
    expect(thumbTop(at(-50), thumb)).toBe(0);
    expect(thumbTop(at(99_999), thumb) + thumb).toBeCloseTo(768);
    for (const y of [0, 1_234, 4_050, 8_100]) {
      const top = thumbTop(at(y), thumb);
      expect(scrollForThumb(top, PAGE, thumb)).toBeCloseTo(y);
    }
    expect(scrollForThumb(-40, PAGE, thumb)).toBe(0);
    expect(scrollForThumb(9_999, PAGE, thumb)).toBe(8_100);
  });

  it("REQ-MOT-08 a part's mark is where the thumb's middle stands as the part's top reaches the middle of the screen", () => {
    const thumb = thumbHeight(PAGE);
    const partTop = 3_000;
    const y = partTop - PAGE.viewHeight / 2;
    expect(markY(partTop, PAGE, thumb)).toBeCloseTo(
      thumbTop(at(y), thumb) + thumb / 2,
    );
    // Where the thumb keeps its true size, the mark is the part's place in
    // the page, scaled to the track.
    expect(markY(partTop, PAGE, thumb)).toBeCloseTo((partTop / 9_000) * 768);
    expect(markY(0, PAGE, thumb)).toBeCloseTo(0);
    expect(markY(9_000, PAGE, thumb)).toBeCloseTo(768);
  });

  it("REQ-MOT-08 the reading line is the middle of the screen, sliding to its foot by the page's end", () => {
    expect(readingLine(at(0))).toBe(450);
    expect(readingLine(at(3_000))).toBe(3_450);
    expect(readingLine(at(8_100))).toBe(8_100 + 899);
    const before = readingLine(at(7_650));
    expect(before).toBe(7_650 + 450);
    expect(readingLine(at(7_875))).toBeGreaterThan(7_875 + 450);
    // A page shorter than half a screen of scroll still starts at the middle.
    const short = { ...PAGE, pageHeight: 1_200 };
    expect(readingLine(at(0, short))).toBe(450);
    expect(readingLine(at(300, short))).toBe(300 + 899);
  });

  it("REQ-MOT-08 the part the visitor is in is the last one passed, with any part level with it", () => {
    const tops = [500, 2_000, 2_000, 4_000];
    expect(currentParts(tops, 100)).toEqual([]);
    expect(currentParts(tops, 500)).toEqual([0]);
    expect(currentParts(tops, 1_999)).toEqual([0]);
    expect(currentParts(tops, 2_500)).toEqual([1, 2]);
    expect(currentParts(tops, 9_000)).toEqual([3]);
  });

  it("REQ-MOT-08 names beside the rail never overlap and stay on the track", () => {
    const gap = RAIL_LABEL_GAP_PX;
    const out = spreadLabels([100, 105, 108, 400], 768);
    expect(out[0]).toBe(100);
    for (let index = 1; index < out.length; index += 1) {
      expect((out[index] ?? 0) - (out[index - 1] ?? 0)).toBeGreaterThanOrEqual(
        gap,
      );
    }
    expect(out[3]).toBe(400);
    const crowded = spreadLabels([760, 762, 765, 768], 768);
    expect(crowded[3]).toBe(768 - gap / 2);
    expect(crowded[0]).toBeGreaterThanOrEqual(gap / 2);
    for (let index = 1; index < crowded.length; index += 1) {
      expect(
        (crowded[index] ?? 0) - (crowded[index - 1] ?? 0),
      ).toBeGreaterThanOrEqual(gap - 1e-9);
    }
    expect(spreadLabels([], 768)).toEqual([]);
    expect(spreadLabels([0], 768)).toEqual([gap / 2]);
  });

  it("REQ-MOT-08 a held screen counts only while it fills the whole screen", () => {
    const held = [{ top: 1_000, bottom: 3_400 }];
    expect(fillsScreen(held, 998, 900)).toBe(false);
    expect(fillsScreen(held, 999, 900)).toBe(true);
    expect(fillsScreen(held, 1_000, 900)).toBe(true);
    expect(fillsScreen(held, 2_500, 900)).toBe(true);
    expect(fillsScreen(held, 2_502, 900)).toBe(false);
    expect(fillsScreen([], 1_000, 900)).toBe(false);
  });

  it("REQ-MOT-08 the tone: dark over a light picture, the glow over the field, the paper colour elsewhere", () => {
    const tones = [
      { top: 0, bottom: 2_000, tone: "field" as const },
      { top: 2_000, bottom: 3_000, tone: "read" as const },
    ];
    const lights = [{ top: 500, bottom: 900 }];
    expect(toneAt(100, tones, lights)).toBe("field");
    expect(toneAt(600, tones, lights)).toBe("light");
    expect(toneAt(2_500, tones, lights)).toBe("read");
    expect(toneAt(5_000, tones, lights)).toBe("read");
    expect(toneAt(100, [], [])).toBe("read");
  });
});
