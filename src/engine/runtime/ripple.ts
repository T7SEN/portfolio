// The ripple (REQ-FORM-05) as numbers: one ring that leaves the middle of
// the screen, crosses it and is gone, pushing each particle outward a little
// and lifting its light as it passes. No three.js here, so it is tested in
// Node; simulation.ts rippleFor mirrors rippleAt in TSL. Each particle's part
// comes from its own place on the screen and the ripple's clock alone, with
// no other particle read or written, so it is the same on WebGPU and on
// WebGL2 (REQ-ENG-05). It changes only where a particle is drawn and how
// bright: the simulation keeps every particle where the story holds it, so
// the field is the story's own again the moment the clock ends.

/** The ripple's length in seconds of the field's own time. */
export const RIPPLE_SECONDS = 1.8;

/**
 * Distances are shares of the frame's half diagonal from the middle of the
 * screen: 0 the middle, 1 a corner. The ring is RIPPLE_WIDTH to each side of
 * its crest.
 */
export const RIPPLE_WIDTH = 0.16;
/**
 * The ring keeps its full strength to RIPPLE_FADE_FROM, the corners, and
 * has none from RIPPLE_REACH on, past every edge of the screen. The crest
 * runs on a ring's width past that, so no particle is still inside the ring
 * when the clock ends and nothing snaps back.
 */
export const RIPPLE_FADE_FROM = 1;
export const RIPPLE_REACH = 1.25;

/** How far the crest pushes a particle outward, as a share of the half height. */
export const RIPPLE_PUSH = 0.05;
/**
 * How much of its own light a particle gains at the crest. One slow pass of
 * a ring this faint is no flash (WCAG 2.3.1): nothing on the screen goes
 * dark, and no part of it is lit twice.
 */
export const RIPPLE_LIFT = 0.4;

function smoothstep(from: number, to: number, value: number): number {
  const share = Math.min(Math.max((value - from) / (to - from), 0), 1);
  return share * share * (3 - 2 * share);
}

/**
 * Where the crest is so many seconds after the ripple began: a ring's width
 * behind the middle at 0, so the middle starts at rest, and a ring's width
 * past RIPPLE_REACH at the end.
 */
export function rippleFront(seconds: number): number {
  const share = Math.min(Math.max(seconds / RIPPLE_SECONDS, 0), 1);
  return share * (RIPPLE_REACH + 2 * RIPPLE_WIDTH) - RIPPLE_WIDTH;
}

/**
 * The ripple on one particle, from the seconds since it began and the
 * particle's distance from the middle of the screen: push, how far outward
 * it is drawn, as a share of the half height; lift, the share of its own
 * light it gains. Both 0 before the ripple begins and from its end on.
 */
export function rippleAt(
  seconds: number,
  distance: number,
): { push: number; lift: number } {
  if (!(seconds > 0) || !(seconds < RIPPLE_SECONDS) || !(distance >= 0)) {
    return { push: 0, lift: 0 };
  }
  const crest =
    1 - smoothstep(0, RIPPLE_WIDTH, Math.abs(distance - rippleFront(seconds)));
  const strength = 1 - smoothstep(RIPPLE_FADE_FROM, RIPPLE_REACH, distance);
  const wave = crest * strength;
  return { push: wave * RIPPLE_PUSH, lift: wave * RIPPLE_LIFT };
}
