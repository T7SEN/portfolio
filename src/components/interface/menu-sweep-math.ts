/**
 * The menu's halftone open and close as plain numbers, tested in Node
 * (REQ-MOT-07, D-227). The dots grow out of the Menu control's rim on the
 * menu's own lattice: a dot is nothing ahead of the front, swells over BAND
 * px behind it, and past that fills its cell, so the menu's black is whole
 * once the front has passed the far corner by BAND. The control itself stays
 * on top throughout, and the dots shrink back to its rim on close.
 */

/** The menu lattice's pitch, LATTICE in menu-dialog.tsx. */
export const SWEEP_CELL = 18;

/** A dot this large fills its cell: half the diagonal of 18 px is 12.7. */
export const SWEEP_DOT_MAX = 13;

/** How far behind the front a dot takes to grow from nothing to full, in px. */
export const SWEEP_BAND = 150;

export const SWEEP_OPEN_MS = 760;
export const SWEEP_CLOSE_MS = 560;

/**
 * The most the open's clock moves on from one drawn frame to the next, a
 * frame at 30 per second: a page kept busy by the menu's mount slows the
 * open rather than skipping it, so it is always seen leaving the control
 * [T7SEN, 22 Nov 2026: it "opens from the right top corner"].
 */
export const SWEEP_MAX_STEP_MS = 34;

/** On close the parts fade first; the dots start back this much later. */
export const SWEEP_CLOSE_LEAD_MS = 90;

/**
 * How long a closed menu stays mounted: Radix Presence keeps it while its
 * CSS hold animation runs (menu-dialog.tsx), which takes this length, or
 * less when the menu closes before it has opened (closeMs).
 */
export const MENU_CLOSE_HOLD_MS = SWEEP_CLOSE_LEAD_MS + SWEEP_CLOSE_MS;

export type Bezier = readonly [number, number, number, number];

/** The close's pace: quick across, slowing into the control. */
export const SWEEP_CLOSE_EASE: Bezier = [0.55, 0, 0.35, 1];

/**
 * The open's pace: the close's played backwards, cubic-bezier(1 - x2,
 * 1 - y2, 1 - x1, 1 - y1), so the dots leave the control as slowly as they
 * come back to it [T7SEN, 22 Nov 2026].
 */
export const SWEEP_OPEN_EASE: Bezier = [
  1 - SWEEP_CLOSE_EASE[2],
  1 - SWEEP_CLOSE_EASE[3],
  1 - SWEEP_CLOSE_EASE[0],
  1 - SWEEP_CLOSE_EASE[1],
];

/** The site's settle (hover.ts): quick out, long tail. */
export const EASE_OUT_EXPO: Bezier = [0.16, 1, 0.3, 1];

/** The rows' titles sliding up from behind their rules. */
export const EASE_SLIDE: Bezier = [0.22, 1, 0.36, 1];

/** The menu's parts as they come in and go (ms; px). */
export const PART = {
  /** Every part but the bar goes at once when the menu closes; the bar stays. */
  fadeOutMs: 140,
  /** A part that is not a row rises this far as it comes in. */
  rise: 16,
  riseMs: 480,
  /** A row's rule draws in from the inline start. */
  ruleMs: 560,
  /** Then its title slides up from behind it. */
  slideMs: 640,
  slideDelayMs: 40,
} as const;

/** The Close control's lines turning into its cross, and back. */
export const ICON_MORPH_MS = 420;

/** The preview when the row in hover or focus changes (ms; px). */
export const PREVIEW = {
  outMs: 120,
  outRise: 6,
  inMs: 320,
  inRise: 8,
  /** The new shape settles from a little larger. */
  settleMs: 650,
  settleScale: 1.06,
  /** Calm: a crossfade only. */
  calmOutMs: 100,
  calmInMs: 150,
} as const;

/**
 * How long a link in the menu waits for its page before the menu closes
 * anyway: the page then moves with the menu gone, as before D-227.
 */
export const LEAVE_LIMIT_MS = 1500;

/** CSS cubic-bezier(x1, y1, x2, y2) as a function of progress, 0 to 1. */
export function cubicBezier([x1, y1, x2, y2]: Bezier): (x: number) => number {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sampleX = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sampleY = (t: number) => ((ay * t + by) * t + cy) * t;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let low = 0;
    let high = 1;
    let t = x;
    for (let step = 0; step < 40; step += 1) {
      const value = sampleX(t);
      if (Math.abs(value - x) < 1e-6) break;
      if (value < x) low = t;
      else high = t;
      t = (low + high) / 2;
    }
    return sampleY(t);
  };
}

export const cssEase = ([x1, y1, x2, y2]: Bezier) =>
  `cubic-bezier(${x1}, ${y1}, ${x2}, ${y2})`;

export type Point = { x: number; y: number };
export type Box = { left: number; top: number; right: number; bottom: number };

/** The distance from the origin to the screen's farthest corner. */
export function sweepReach(origin: Point, width: number, height: number) {
  return Math.max(
    Math.hypot(origin.x, origin.y),
    Math.hypot(width - origin.x, origin.y),
    Math.hypot(origin.x, height - origin.y),
    Math.hypot(width - origin.x, height - origin.y),
  );
}

/** The distance from the origin to a box's farthest corner. */
export function farCorner(box: Box, origin: Point) {
  return Math.max(
    Math.hypot(box.left - origin.x, box.top - origin.y),
    Math.hypot(box.right - origin.x, box.top - origin.y),
    Math.hypot(box.left - origin.x, box.bottom - origin.y),
    Math.hypot(box.right - origin.x, box.bottom - origin.y),
  );
}

/**
 * Where the front is on open, in px from the origin, at eased progress e:
 * from the control's rim, which stays on top of the dots [T7SEN, 22 Nov
 * 2026], out past the far corner.
 */
export function openFront(e: number, reach: number, rim = 0) {
  return rim + e * (reach + SWEEP_BAND - rim);
}

/** Where the front is on close, at eased progress e: back to the rim. */
export function closeFront(e: number, reach: number, rim = 0) {
  return rim + (1 - e) * (reach + SWEEP_BAND - rim);
}

/** The shortest close: never less than the parts take to go. */
export const SWEEP_CLOSE_MIN_MS = 200;

/**
 * How long the dots take back to the rim from a front this far out: the
 * whole close from a full screen, and in proportion from an open stopped
 * part way, so they go back at the same speed.
 */
export function closeMs(start: number, reach: number, rim = 0) {
  const share = (start - rim) / (closeFront(0, reach, rim) - rim);
  return Math.max(SWEEP_CLOSE_MIN_MS, Math.round(SWEEP_CLOSE_MS * share));
}

/**
 * A dot's size at a distance from the origin, 0 (none) to 1 (fills its
 * cell), for a front this far out.
 */
export function dotFill(front: number, distance: number) {
  return Math.min(1, Math.max(0, (front - distance) / SWEEP_BAND));
}

const STEPS = 400;

/**
 * The moment (ms) the opening dots are whole behind every corner of a box
 * whose far corner is this far out: when the part shows.
 */
export function coverAt(far: number, reach: number, rim = 0) {
  const ease = cubicBezier(SWEEP_OPEN_EASE);
  for (let step = 0; step <= STEPS; step += 1) {
    const p = step / STEPS;
    if (openFront(ease(p), reach, rim) >= far + SWEEP_BAND) {
      return p * SWEEP_OPEN_MS;
    }
  }
  return SWEEP_OPEN_MS;
}

export type Rgb = readonly [number, number, number];

export function hexRgb(hex: string): Rgb {
  const value = Number.parseInt(hex.replace("#", ""), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

/**
 * A dot's colour by its fill: glow at the front, into the menu's black as
 * it grows, so the front reads as the field's violet halftone.
 */
export function dotColour(fill: number, glow: Rgb, black: Rgb): Rgb {
  const mix = Math.min(1, Math.max(0, (fill - 0.12) / 0.7));
  return [0, 1, 2].map((i) =>
    Math.round(glow[i]! + (black[i]! - glow[i]!) * mix),
  ) as unknown as Rgb;
}

type Segment = readonly [number, number, number, number];

/** The Menu icon's two lines (menu-icons.tsx), as two segments. */
export const ICON_LINES: readonly [Segment, Segment] = [
  [4, 9, 20, 9],
  [4, 15, 14, 15],
];

/** The Close icon's cross, in the same order: the long line, the short. */
export const ICON_CROSS: readonly [Segment, Segment] = [
  [6, 6, 18, 18],
  [18, 6, 6, 18],
];

/** The icon's path at t: 0 the two lines, 1 the cross. */
export function iconPath(t: number) {
  const k = Math.min(1, Math.max(0, t));
  const [a, b] = [0, 1].map((line) =>
    ICON_LINES[line]!.map((value, i) =>
      Number((value + (ICON_CROSS[line]![i]! - value) * k).toFixed(3)),
    ),
  ) as [number[], number[]];
  return `M${a[0]} ${a[1]}L${a[2]} ${a[3]}M${b[0]} ${b[1]}L${b[2]} ${b[3]}`;
}
