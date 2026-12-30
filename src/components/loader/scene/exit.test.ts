import { describe, expect, test } from "vitest";

import { LABEL_FADE_MS } from "../loader-config";

import { EXIT_MS, exitFrame } from "./exit";

const sweep = Array.from({ length: 501 }, (_, i) => i / 500);
const HOLE = 19;
const reach = Math.hypot(640, 446);
const at = (l: number) => exitFrame(l, reach, HOLE);

describe("the loader's exit", () => {
  test("REQ-LOAD-01 the fall through the hole takes 1 s", () => {
    expect(EXIT_MS).toBe(1000);
  });

  test("REQ-LOAD-01 it starts from the scene as it stands: nothing has grown, faded or opened", () => {
    expect(at(0)).toMatchObject({
      plate: 1,
      fade: 0,
      matter: 0,
      zoom: 1,
      cut: HOLE,
      open: 0,
    });
  });

  test("REQ-LOAD-01 REQ-A11Y-06 the label's patch fades with the label, no sooner", () => {
    const gone = LABEL_FADE_MS / EXIT_MS;
    expect(at(gone / 2).plate).toBeCloseTo(0.5, 9);
    expect(at(gone).plate).toBe(0);
    // Until then the opening stays above the patch, so the label never lies
    // on the page showing through: 178 px below the hole, the patch 56 high.
    expect(at(gone).cut).toBeLessThan(178 + 18 - 56);
  });

  test("REQ-LOAD-01 everything grows from the hole without a stop, by almost the same factor in every moment", () => {
    let last = 0;
    for (const l of sweep) {
      expect(at(l).zoom).toBeGreaterThan(last);
      last = at(l).zoom;
    }
    const factors = [0.2, 0.4, 0.6, 0.8].map(
      (l) => at(l + 0.1).zoom / at(l).zoom,
    );
    expect(Math.max(...factors) / Math.min(...factors)).toBeLessThan(1.1);
  });

  test("REQ-LOAD-01 the matter goes first and does not stop dead, and the page shows whole inside the hole before it passes a third of the way", () => {
    expect(at(0.1).matter).toBeGreaterThan(0);
    expect(at(0.1).matter).toBeLessThan(0.5);
    expect(at(0.3).matter).toBe(1);
    expect(at(0.34).open).toBe(1);
  });

  test("REQ-LOAD-01 at the end the opening's soft edge has passed every corner, on a wide screen and a phone", () => {
    for (const [far, hole] of [
      [reach, HOLE],
      [Math.hypot(187.5, 446), 15],
    ] as const) {
      const end = exitFrame(1, far, hole);
      expect(end.cut - end.edge).toBeGreaterThanOrEqual(far);
      expect(end.open).toBe(1);
      expect(end.fade).toBe(1);
    }
  });
});
