// @vitest-environment node
import { describe, expect, test } from "vitest";

import {
  RIPPLE_FADE_FROM,
  RIPPLE_LIFT,
  RIPPLE_PUSH,
  RIPPLE_REACH,
  RIPPLE_SECONDS,
  RIPPLE_WIDTH,
  rippleAt,
  rippleFront,
} from "./ripple";

const STEPS = 240;
const DISTANCES = Array.from({ length: 61 }, (_, index) => index / 40);

describe("the ripple", () => {
  test("REQ-FORM-05 it lasts about 1.5 to 2 s and starts and ends on nothing at every distance, so the field is the story's own again", () => {
    expect(RIPPLE_SECONDS).toBeGreaterThanOrEqual(1.5);
    expect(RIPPLE_SECONDS).toBeLessThanOrEqual(2);
    for (const distance of DISTANCES) {
      for (const seconds of [-1, 0, RIPPLE_SECONDS, RIPPLE_SECONDS + 1]) {
        expect(rippleAt(seconds, distance)).toEqual({ push: 0, lift: 0 });
      }
      // The frame before the end is already at rest: nothing snaps back.
      const last = rippleAt(RIPPLE_SECONDS - 1e-6, distance);
      expect(last.push).toBeLessThan(1e-6);
      expect(last.lift).toBeLessThan(1e-6);
    }
    expect(rippleAt(Number.NaN, 0.5)).toEqual({ push: 0, lift: 0 });
    expect(rippleAt(1, Number.NaN)).toEqual({ push: 0, lift: 0 });
  });

  test("REQ-FORM-05 one ring leaves the middle and crosses the whole screen: every place on it is reached once, at full strength, later the farther out it is", () => {
    expect(rippleFront(0)).toBeCloseTo(-RIPPLE_WIDTH, 9);
    expect(rippleFront(RIPPLE_SECONDS)).toBeCloseTo(
      RIPPLE_REACH + RIPPLE_WIDTH,
      9,
    );

    let earlier = -1;
    for (const distance of [0, 0.25, 0.5, 0.75, 1]) {
      let peak = 0;
      let peakAt = 0;
      let rises = 0;
      let before = 0;
      let rising = false;
      for (let step = 0; step <= STEPS; step += 1) {
        const seconds = (step / STEPS) * RIPPLE_SECONDS;
        const { push } = rippleAt(seconds, distance);
        if (push > peak) {
          peak = push;
          peakAt = seconds;
        }
        if (push > before + 1e-9 && !rising) rises += 1;
        rising = push > before + 1e-9;
        before = push;
      }
      expect(peak).toBeGreaterThan(RIPPLE_PUSH * 0.98);
      expect(rises).toBe(1);
      expect(peakAt).toBeGreaterThan(earlier);
      earlier = peakAt;
    }
  });

  test("REQ-FORM-05 REQ-ENG-05 a particle's part comes from its own distance and the clock alone, and moves by small steps between two frames", () => {
    for (const distance of DISTANCES) {
      let before = rippleAt(0, distance);
      for (let frame = 1; frame <= RIPPLE_SECONDS * 60 + 1; frame += 1) {
        const now = rippleAt(frame / 60, distance);
        expect(Math.abs(now.push - before.push)).toBeLessThan(
          RIPPLE_PUSH * 0.25,
        );
        expect(Math.abs(now.lift - before.lift)).toBeLessThan(
          RIPPLE_LIFT * 0.25,
        );
        before = now;
      }
    }
    expect(rippleAt(0.7, 0.4)).toEqual(rippleAt(0.7, 0.4));
  });

  test("REQ-FORM-05 no flash: the push is never inward, the light is only ever lifted and by less than half, and nothing past the reach moves", () => {
    expect(RIPPLE_LIFT).toBeLessThan(0.5);
    expect(RIPPLE_FADE_FROM).toBeGreaterThanOrEqual(1);
    for (const distance of DISTANCES) {
      for (let step = 0; step <= STEPS; step += 1) {
        const { push, lift } = rippleAt(
          (step / STEPS) * RIPPLE_SECONDS,
          distance,
        );
        expect(push).toBeGreaterThanOrEqual(0);
        expect(push).toBeLessThanOrEqual(RIPPLE_PUSH);
        expect(lift).toBeGreaterThanOrEqual(0);
        expect(lift).toBeLessThanOrEqual(RIPPLE_LIFT);
        if (distance >= RIPPLE_REACH) expect(push).toBe(0);
      }
    }
  });
});
