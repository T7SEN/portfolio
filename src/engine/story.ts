// The shapes the work chapter forms, one per full study, in the order the page
// lists them. Each forms inside its study row's frame; the short studies have
// no shape. The engine cannot read the content (REQ-ENG-02), so a test on the
// app side checks this list against the full studies in the study index.
//
// This file imports nothing, so app code may read it without pulling three.js
// into the first load.
export const WORK_SHAPES = ["making-of", "coup-online", "archelab"] as const;

/**
 * The making-of chapter's passes in the order the page shows them
 * (REQ-ENG-09). Each is a real step of the halftone frame (runtime/halftone.ts):
 * points, every particle splatted at one texel; velocity, each particle's
 * speed and direction from the simulation; density, the cells' summed tents;
 * glow, the blurred density; final, the halftone screen itself.
 */
export const PASSES = [
  "points",
  "velocity",
  "density",
  "glow",
  "final",
] as const;

export type PassId = (typeof PASSES)[number];

/**
 * The passes each GPU tier draws live, each in its strip; the page shows a
 * still of every other pass, and tier 3 shows only stills (REQ-ENG-09: tier 2
 * shows fewer buffers). Tier 2 leaves out velocity, which costs a second draw
 * of every particle: tried live there with the display's limit off, it took a
 * quarter to a third of the frame rate at every size measured (D-259).
 */
export const LIVE_PASSES: Readonly<Record<1 | 2, readonly PassId[]>> = {
  1: PASSES,
  2: ["points", "density", "glow", "final"],
};

type WorkShape = (typeof WORK_SHAPES)[number];

/**
 * The easter eggs the field plays (REQ-NAV-05): gg, the field spells GG and
 * then falls apart; mark, it re-forms into the T7 mark; flip, the particles
 * rise like rain falling up, hang and settle back. Each plays once over
 * whatever the story shows, then hands back.
 */
export const EGGS = ["gg", "mark", "flip"] as const;

export type EggId = (typeof EGGS)[number];

/**
 * Each egg's length in seconds of the field's own time. The engine sends no
 * event when one ends (REQ-ENG-03), so the page asks for the
 * making-of's mark again by it (mark-hold.ts).
 */
export const EGG_SECONDS: Readonly<Record<EggId, number>> = {
  gg: 4.8,
  mark: 4.4,
  flip: 4.8,
};

/**
 * How long each carry lasts (types.ts, Engine.carry; REQ-MOT-02, REQ-MOT-03),
 * in ms of the field's own time. The engine sends no event when one ends
 * (REQ-ENG-03 keeps five events), so the page times its side of the move by
 * these: how long it keeps the field shown on a page that is not a field
 * route, and when the real title and picture fade in under a re-form.
 * scatter: the field flies outward from where it is and fades out. reform:
 * it flies on arcs into a study page's title and picture, lands by about 70%
 * of the length and fades by its end. gather: it flies in from where it is,
 * or from beyond the screen's edges, into what the page shows.
 */
export const CARRY_SCATTER_MS = 900;
export const CARRY_REFORM_MS = 1300;
export const CARRY_GATHER_MS = 1400;

/**
 * How long the T7 mark takes to form in the making-of's frame once the page
 * has given it the frame's stage, in ms of the field's own time. The engine
 * sends no event for it (REQ-ENG-03), so the page counts this before a
 * picture stands beside the live strips (mark-hold.ts, REQ-ENG-09). Measured
 * headed on tiers 1 and 2: the frame is within a hundredth of its settled
 * look from 2.0 to 2.3 s on, and half formed at 1.5 s.
 */
export const MARK_FORM_MS = 2300;

/**
 * The sound's loudness in the bands the about chapter's three strands follow
 * (REQ-SND-03): the low, middle and high band, each 0 to 1, in the order of
 * the strands (runtime/story.ts STRANDS).
 */
export type AudioLevels = readonly [low: number, mid: number, high: number];

/**
 * Every shape the field can form from a sampled outline: the T7 mark and the
 * T7SEN wordmark of the field chapter, then the work shapes.
 */
export type ShapeId = "logo" | "wordmark" | WorkShape;

/**
 * The share at each end of a work step over which its shape forms or turns
 * into the next: a shape is whole across the middle of its step, from
 * STEP_EDGE to 1 - STEP_EDGE (runtime/story.ts, the work chapter; the page's
 * first step, story-progress.ts).
 */
export const STEP_EDGE = 0.25;

/**
 * The work chapter's progress covers the studies in equal steps: from i / N
 * to (i + 1) / N the field forms WORK_SHAPES[i], N being WORK_SHAPES.length.
 * The page sends progress in those steps, taken from the study row in view,
 * so the shape on screen always belongs to the row it sits in.
 */
export function workStep(progress: number): { index: number; local: number } {
  const count = WORK_SHAPES.length;
  const clamped = Number.isFinite(progress)
    ? Math.min(Math.max(progress, 0), 1)
    : 0;
  const index = Math.min(Math.floor(clamped * count), count - 1);
  return { index, local: clamped * count - index };
}
