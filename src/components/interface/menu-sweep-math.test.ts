import { describe, expect, it } from "vitest";

import { colors } from "@/tokens/colors";

import {
  closeFront,
  closeMs,
  coverAt,
  cubicBezier,
  dotColour,
  dotFill,
  farCorner,
  hexRgb,
  iconPath,
  MENU_CLOSE_HOLD_MS,
  openFront,
  SWEEP_BAND,
  SWEEP_CELL,
  SWEEP_CLOSE_LEAD_MS,
  SWEEP_CLOSE_MIN_MS,
  SWEEP_CLOSE_EASE,
  SWEEP_CLOSE_MS,
  SWEEP_DOT_MAX,
  SWEEP_OPEN_EASE,
  SWEEP_OPEN_MS,
  sweepReach,
} from "./menu-sweep-math";

describe("the menu's halftone (D-227)", () => {
  it("REQ-MOT-07 a close from part way takes its share of the whole close, never less than the parts take to go", () => {
    const reach = 1500;
    const full = closeFront(0, reach, 22);
    expect(closeMs(full, reach, 22)).toBe(SWEEP_CLOSE_MS);
    expect(closeMs(22 + (full - 22) / 2, reach, 22)).toBe(SWEEP_CLOSE_MS / 2);
    expect(closeMs(22, reach, 22)).toBe(SWEEP_CLOSE_MIN_MS);
  });

  it("REQ-MOT-07 a full dot fills its cell, so the menu's black is whole behind the front", () => {
    expect(SWEEP_DOT_MAX * Math.SQRT2).toBeGreaterThanOrEqual(SWEEP_CELL);
  });

  it("REQ-MOT-07 the open is the close played backwards, so the dots leave the control as slowly as they come back to it", () => {
    const open = cubicBezier(SWEEP_OPEN_EASE);
    const close = cubicBezier(SWEEP_CLOSE_EASE);
    for (const t of [0.05, 0.1, 0.2, 0.5, 0.8, 0.95]) {
      expect(open(t)).toBeCloseTo(1 - close(1 - t), 3);
    }
    // In its first tenth the front has gone less than a fortieth of the way.
    expect(open(0.1)).toBeLessThan(0.025);
  });

  it("REQ-MOT-07 the eases are CSS's cubic-bezier, from 0 to 1", () => {
    const ease = cubicBezier(SWEEP_OPEN_EASE);
    expect(ease(0)).toBe(0);
    expect(ease(1)).toBe(1);
    // ease-in-out is half way at half time, by symmetry.
    expect(cubicBezier([0.42, 0, 0.58, 1])(0.5)).toBeCloseTo(0.5, 4);
    let previous = 0;
    for (let x = 0.05; x <= 1; x += 0.05) {
      expect(ease(x)).toBeGreaterThanOrEqual(previous);
      previous = ease(x);
    }
  });

  it("REQ-MOT-07 the front reaches past the far corner by a band on open, and back to nothing on close", () => {
    const reach = sweepReach({ x: 1200, y: 48 }, 1280, 800);
    expect(reach).toBeCloseTo(Math.hypot(1200, 752), 6);
    expect(openFront(0, reach)).toBe(0);
    expect(openFront(1, reach)).toBe(reach + SWEEP_BAND);
    expect(closeFront(0, reach)).toBe(reach + SWEEP_BAND);
    expect(closeFront(1, reach)).toBe(0);
  });

  it("REQ-MOT-07 the dots grow from the control's rim and shrink back to it, the control staying on top", () => {
    const rim = 22;
    const reach = sweepReach({ x: 1202, y: 50 }, 1280, 800);
    expect(openFront(0, reach, rim)).toBe(rim);
    expect(openFront(1, reach, rim)).toBe(reach + SWEEP_BAND);
    expect(closeFront(0, reach, rim)).toBe(reach + SWEEP_BAND);
    expect(closeFront(1, reach, rim)).toBe(rim);
    // At the start no dot shows past the rim; the first ones are at it.
    expect(dotFill(openFront(0, reach, rim), rim + 1)).toBe(0);
    // Starting at the rim, every part shows a little sooner.
    expect(coverAt(400, reach, rim)).toBeLessThan(coverAt(400, reach));
  });

  it("REQ-MOT-07 a dot is nothing ahead of the front, grows over the band behind it, and fills past it", () => {
    expect(dotFill(100, 120)).toBe(0);
    expect(dotFill(100, 100)).toBe(0);
    expect(dotFill(100, 100 - SWEEP_BAND / 2)).toBeCloseTo(0.5, 6);
    expect(dotFill(100, 100 - SWEEP_BAND)).toBe(1);
    expect(dotFill(100, -400)).toBe(1);
  });

  it("REQ-MOT-07 a part shows once the dots behind its far corner are whole: near ones first, all within the open", () => {
    const origin = { x: 1200, y: 48 };
    const reach = sweepReach(origin, 1280, 800);
    const near = farCorner(
      { left: 1160, top: 28, right: 1240, bottom: 68 },
      origin,
    );
    const far = farCorner(
      { left: 56, top: 700, right: 300, bottom: 760 },
      origin,
    );
    expect(near).toBeCloseTo(Math.hypot(40, 20), 6);
    expect(coverAt(near, reach)).toBeLessThan(coverAt(far, reach));
    expect(coverAt(reach, reach)).toBeLessThanOrEqual(SWEEP_OPEN_MS);
    expect(coverAt(0, reach)).toBeGreaterThan(0);
  });

  it("REQ-MOT-07 a closed menu is held for the parts' lead and the dots' way back", () => {
    expect(MENU_CLOSE_HOLD_MS).toBe(SWEEP_CLOSE_LEAD_MS + SWEEP_CLOSE_MS);
  });

  it("REQ-MOT-07 the dots are glow at the front and the menu's black once grown", () => {
    const glow = hexRgb(colors.glow);
    const black = hexRgb(colors.void);
    expect(hexRgb("#A78BFA")).toEqual([167, 139, 250]);
    expect(dotColour(0.05, glow, black)).toEqual(glow);
    expect(dotColour(0.95, glow, black)).toEqual(black);
  });

  it("REQ-MOT-07 the icon turns from Menu's two lines into Close's cross", () => {
    // The same lines as MenuIcon's "M4 9h16M4 15h10", and MenuCloseIcon's path.
    expect(iconPath(0)).toBe("M4 9L20 9M4 15L14 15");
    expect(iconPath(1)).toBe("M6 6L18 18M18 6L6 18");
    expect(iconPath(0.5)).toBe("M5 7.5L19 13.5M11 10.5L10 16.5");
    expect(iconPath(-1)).toBe(iconPath(0));
    expect(iconPath(2)).toBe(iconPath(1));
  });
});
