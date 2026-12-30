// The exit as a timeline: for a share of its length, what each part of the
// scene does. The drawing reads this and nothing else, so the timing is
// tested without a canvas.

import { LABEL_FADE_MS } from "../loader-config";

import { clamp01, smooth } from "./math";

/** The exit's length: the cover lifts with it on every outcome. */
export const EXIT_MS = 1000;

export interface ExitFrame {
  /** The label's dark patch, gone with the label. */
  plate: number;
  /** How far the stars, the grid and the disk have faded out. */
  fade: number;
  /** How far the falling matter and a step's wave have faded out. */
  matter: number;
  /** How far everything has grown from the hole's centre. */
  zoom: number;
  /** The radius of the opening that shows the page: the hole itself. */
  cut: number;
  /** The width of the opening's soft edge, inside it. */
  edge: number;
  /** How far the page shows in the opening, 0 to 1. */
  open: number;
}

/**
 * The fall through the hole: it grows by almost the same factor in every
 * moment, as a thing does when it comes nearer, and the page shows inside
 * it. reach is the hole centre's distance to the farthest corner, so at the
 * end the opening's soft edge has passed every corner.
 */
export function exitFrame(l: number, reach: number, hole: number): ExitFrame {
  const zoom = ((reach * 1.12) / hole) ** (clamp01(l) ** 1.12);
  const cut = hole * zoom;
  return {
    plate: 1 - clamp01((l * EXIT_MS) / LABEL_FADE_MS),
    fade: smooth(0.72, 1, l),
    matter: smooth(0, 0.3, l),
    zoom,
    cut,
    edge: Math.min(cut, 3 + cut * 0.07),
    open: smooth(0.02, 0.34, l),
  };
}
