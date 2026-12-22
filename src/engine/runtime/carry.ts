// The carry (types.ts, Engine.carry; REQ-MOT-02, REQ-MOT-03) as numbers:
// the field scattering as the page leaves home, re-forming into a study
// page's title and picture, gathering as the page comes home. No three.js
// here, so it is tested in Node; carry-nodes.ts builds the same rules in TSL
// for the compute node and the field's vertex stage, and names the rule each
// part mirrors. Every particle's part comes from its own seed, its
// own place and speed and the carry's clock, with no other particle read or
// written, so it runs the same on WebGPU and on WebGL2 (REQ-ENG-05).

import { CARRY_GATHER_MS, CARRY_REFORM_MS, CARRY_SCATTER_MS } from "../story";
import type { CarryLine, CarryMove, Point, Stage } from "../types";
import {
  AMBIENT_TONE,
  FILL_TONE,
  ON_SCREEN,
  smoothstep,
} from "./halftone-rules";

export type CarryType = CarryMove["type"];

/**
 * The carry's state as the shaders read it, a whole number held in a float.
 * held: a scatter or a re-form that has reached its end and keeps the field
 * where it left it, dark, until the next move or null.
 */
export const CARRY_KIND = {
  none: 0,
  scatter: 1,
  reform: 2,
  gather: 3,
  held: 4,
} as const;

/** A move's length in seconds of the field's own time. */
export function carryLength(type: CarryType): number {
  const ms =
    type === "scatter"
      ? CARRY_SCATTER_MS
      : type === "reform"
        ? CARRY_REFORM_MS
        : CARRY_GATHER_MS;
  return ms / 1000;
}

/**
 * The particle's own numbers for the carry, each the fract of a mix of its
 * seed (runtime/story.ts, trait), independent of the story's TRAITS.
 * pick: title, picture or none in a re-form. delay: when its flight starts.
 * speed: how far it flies in a scatter, how hard its burst kicks. turn: how
 * far its line leans off the straight one. arc: how far its flight bows to
 * one side. kick: the burst's direction. jitterX and jitterY: where it lands
 * inside its target point's share.
 */
export const CARRY_TRAITS = {
  pick: [17.93, 63.41, 29.87],
  delay: [71.03, 7.37, 41.59],
  speed: [5.71, 37.13, 93.07],
  turn: [43.29, 89.71, 11.03],
  arc: [97.61, 23.17, 53.39],
  kick: [13.07, 59.83, 79.21],
  jitterX: [23.41, 3.77, 71.13],
  jitterY: [5.93, 87.61, 13.27],
} as const;

// The scatter, timed as the mockup of 21 Nov 2026 has it: each particle
// flies outward from where it is along the line from the centre through it,
// at a start speed and an even acceleration, so it goes SCATTER_START of its
// way at the start speed and the rest by speeding up.
/**
 * How far a particle flies, as a share of the frame's longer side: from 21
 * Nov 2026 a wider burst than first built (1.15; T7SEN's answer 61).
 */
export const SCATTER_FAR = 1.35;
/**
 * Each particle flies its own multiple of that, from one to the other, more
 * of them far than near (scatterSpread), so the burst is a filled disc that
 * grows, not a ring: with a million particles the mockup's even 0.6 to 1.4
 * drew a ring with a hard inner edge (headed, 21 Nov 2026).
 */
export const SCATTER_SPREAD_MIN = 0.2;
export const SCATTER_SPREAD_MAX = 1.4;
export const SCATTER_START = 0.12;
/** The most a particle's line leans off the straight one, in radians. */
export const SCATTER_TURN = 0.25;
/** Moving particles brighten by this share over the first quarter (first built 0.3). */
export const SCATTER_LIFT = 0.9;
export const SCATTER_LIFT_TO = 0.25;
/** Then they fade, from this share of the length to its end (first built 0.3). */
export const SCATTER_FADE_FROM = 0.5;
/**
 * The hero's dot, drawn by the halftone's screen pass, gives its light up to
 * the particles leaving it by this share of the length (120 ms of 900); the
 * work frame's lattice, and the white of a shape that flies apart, by this
 * one: the new page's words come in over the burst, and its veil keeps muted
 * text readable over the glow, not over white (REQ-A11Y-06, D-230).
 */
export const DOT_GONE = 0.13;
export const FRAME_GONE = 0.3;

// The re-form, as the mockup of 21 Nov 2026 times it: a short burst, then
// each particle's flight into its point, starting after its own delay;
// landed by REFORM_LAND, faded by the end.
/** The burst, as a share of the length (240 ms of 1.3 s). */
export const REFORM_BURST = 0.185;
/** The most a flight waits after the burst, as a share (180 ms). */
export const REFORM_DELAY = 0.14;
/**
 * The flight's pull, as a rate per length: each step the particle moves
 * toward its point at this rate over the length times the way left, so it
 * slows as it lands and never overshoots. The rate eases in over
 * REFORM_RAMP of the length.
 */
export const REFORM_RATE = 16;
export const REFORM_RAMP = 0.08;
/** Every particle with a point is on it by this share of the length. */
export const REFORM_LAND = 0.7;
/** The re-formed title and picture fade from here to the end. */
export const REFORM_FADE_FROM = 0.77;
/** The burst's kick, as CSS pixels the particle travels before it stops. */
export const REFORM_BURST_MIN_PX = 12;
export const REFORM_BURST_MAX_PX = 40;
/** The burst slows over this share of the length (80 ms). */
export const REFORM_BURST_SLOW = 0.06;
/**
 * A particle with no point keeps drifting the way its burst sent it, slowing
 * over this share, and fades over REFORM_DRIFT_FADE after the burst.
 */
export const REFORM_DRIFT_SLOW = 0.2;
export const REFORM_DRIFT_FADE = 0.46;
/** The burst leans upward by this share of its speed. */
export const REFORM_UP = 0.2;
/** A landing particle takes its point's light over this share of its flight. */
export const REFORM_LIGHT_LAND = 0.3;
/**
 * The most a flight bows to one side, as a share of the way left, over the
 * first REFORM_ARC_SPAN of the length after it starts.
 */
export const REFORM_ARC = 0.35;
export const REFORM_ARC_SPAN = 0.4;
/**
 * The share of the particles that fly into the title and into the picture;
 * the rest, and the picture's share when no picture is on the first screen,
 * drift and fade.
 */
export const TITLE_SHARE = 0.3;
export const PICTURE_SHARE = 0.5;
/**
 * The tone the title's and the picture's cells reach (halftone-rules.ts):
 * the title's strokes past DENSE_WHITE_TO, so they turn the near white text
 * token, as the page's title is; the picture at a formation's fill.
 */
export const TITLE_TONE = 1.6;
export const PICTURE_TONE = FILL_TONE;
/** The densest cells turn white as the title lands, and back as it fades. */
export const REFORM_WHITE_FROM = 0.45;
export const REFORM_WHITE_TO = REFORM_LAND;

// The gather, as the mockup times it: each particle starts
// after its own delay, the hero dot's own last, and flies into its place in
// the story, slowing as it lands.
/** The most a particle the story shows waits, as a share (250 ms of 1.4 s). */
export const GATHER_DELAY_SEEN = 0.18;
/** The hero dot's own particles start between these shares (200 to 450 ms). */
export const GATHER_DELAY_DOT_FROM = 0.14;
export const GATHER_DELAY_DOT_TO = 0.32;
/**
 * The flight's pull as a rate per length, as REFORM_RATE, eased in over
 * GATHER_RAMP of the length, so each particle sets off slowly from the
 * screen's edge, speeds up and slows as it lands.
 */
export const GATHER_RATE = 11;
export const GATHER_RAMP = 0.15;
/** Every particle is in its place, to within a few pixels, by this share. */
export const GATHER_LAND = 0.85;
/** A particle from beyond the edges is lit over this share of its flight. */
export const GATHER_FADE_IN = 0.09;
/**
 * From beyond the edges: a particle starts on the line from the centre
 * through its place, leaning by up to GATHER_TURN radians, this far past the
 * screen's edge as a share of the half height.
 */
export const GATHER_EDGE_MIN = 0.05;
export const GATHER_EDGE_MAX = 0.25;
export const GATHER_TURN = 0.3;
export const GATHER_ARC = 0.3;
export const GATHER_ARC_SPAN = 0.55;
/** The hero's dot is lit again from here to the end; the frame's lattice from here. */
export const DOT_BACK = 0.75;
export const FRAME_BACK = 0.6;

/** The scatter's centre is the hero's dot while its light is above this. */
export const DOT_CENTRE_LIGHT = 0.3;

function unit(value: number): number {
  return Number.isFinite(value) ? Math.min(Math.max(value, 0), 1) : 0;
}

function mixed(from: number, to: number, share: number): number {
  return from + (to - from) * share;
}

/** How far a particle flies in a scatter, a multiple of SCATTER_FAR's distance. */
export function scatterSpread(speedTrait: number): number {
  return mixed(
    SCATTER_SPREAD_MIN,
    SCATTER_SPREAD_MAX,
    Math.sqrt(unit(speedTrait)),
  );
}

/**
 * How far along its way a scattering particle is at a share of the length,
 * as a share of its whole flight: SCATTER_START of it at the start speed,
 * the rest by the even acceleration.
 */
export function scatterPath(share: number): number {
  const k = unit(share);
  return SCATTER_START * k + (1 - SCATTER_START) * k * k;
}

/**
 * The start speed and the acceleration that fly a particle `distance` in
 * `seconds` along scatterPath, in the units of the distance.
 */
export function scatterMotion(
  distance: number,
  seconds: number,
): { speed: number; accel: number } {
  const length = Math.max(seconds, 1e-3);
  return {
    speed: (SCATTER_START * distance) / length,
    accel: (2 * (1 - SCATTER_START) * distance) / (length * length),
  };
}

/** The scatter's light on every particle: a lift, then the fade out. */
export function scatterLight(share: number): number {
  const k = unit(share);
  return (
    (1 + SCATTER_LIFT * smoothstep(0, SCATTER_LIFT_TO, k)) *
    (1 - smoothstep(SCATTER_FADE_FROM, 1, k))
  );
}

/** When a particle's re-form flight starts, in seconds. */
export function reformStart(delayTrait: number, seconds: number): number {
  return (REFORM_BURST + REFORM_DELAY * unit(delayTrait)) * seconds;
}

/** When a particle's gather flight starts, in seconds; the dot's own last. */
export function gatherStart(
  delayTrait: number,
  inDot: boolean,
  seconds: number,
): number {
  const share = inDot
    ? mixed(GATHER_DELAY_DOT_FROM, GATHER_DELAY_DOT_TO, unit(delayTrait))
    : GATHER_DELAY_SEEN * unit(delayTrait);
  return share * seconds;
}

export type TargetClass = "title" | "picture" | null;

/** Where a particle flies in a re-form, from its pick and the targets there are. */
export function targetClass(
  pickTrait: number,
  titlePoints: number,
  picturePoints: number,
): TargetClass {
  const pick = unit(pickTrait);
  if (pick < TITLE_SHARE) return titlePoints > 0 ? "title" : null;
  if (pick < TITLE_SHARE + PICTURE_SHARE) {
    return picturePoints > 0 ? "picture" : null;
  }
  return null;
}

/**
 * The burst's kick, in the units of pixel (world units, or CSS pixels at 1),
 * a second: at the particle's own angle, leaning up, fast enough to travel
 * its own share of REFORM_BURST_MIN_PX to REFORM_BURST_MAX_PX as it slows.
 */
export function burstKick(
  kickTrait: number,
  speedTrait: number,
  pixel: number,
  seconds: number,
): Point {
  const angle = kickTrait * 2 * Math.PI;
  const speed =
    (mixed(REFORM_BURST_MIN_PX, REFORM_BURST_MAX_PX, unit(speedTrait)) *
      pixel) /
    (seconds * REFORM_BURST_SLOW);
  return {
    x: Math.cos(angle) * speed,
    y: (Math.sin(angle) + REFORM_UP) * speed,
  };
}

/** A flight's bow: 0 at its start, most halfway, 0 again at its span. */
export function bow(seconds: number, span: number): number {
  const share = unit(seconds / Math.max(span, 1e-3));
  return 4 * share * (1 - share);
}

/** A moving body in the plane, as one particle in the compute node. */
export interface Body {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

/**
 * One scatter step of one particle, as carry-nodes.ts steps it: on the
 * first step it takes its start speed outward, then speeds up outward by the
 * even acceleration. outward is a unit vector; distance is how far it flies.
 */
export function stepScatter(
  body: Body,
  outward: Point,
  distance: number,
  seconds: number,
  first: boolean,
  step: number,
): Body {
  const { speed, accel } = scatterMotion(distance, seconds);
  const vx = (first ? outward.x * speed : body.vx) + outward.x * accel * step;
  const vy = (first ? outward.y * speed : body.vy) + outward.y * accel * step;
  return { x: body.x + vx * step, y: body.y + vy * step, vx, vy };
}

/**
 * One re-form step of one particle. On the first step it takes its burst
 * kick, which slows over REFORM_BURST_SLOW of the length (REFORM_DRIFT_SLOW
 * for one with no point); from its own start a particle with a point moves
 * toward it at the flight's rate, eased in, its own speed then that of the
 * pull alone.
 */
export function stepReform(
  body: Body,
  target: Point | null,
  kick: Point,
  clock: number,
  start: number,
  seconds: number,
  first: boolean,
  step: number,
): Body {
  const slow =
    (target === null ? REFORM_DRIFT_SLOW : REFORM_BURST_SLOW) * seconds;
  const damp = Math.max(1 - step / slow, 0);
  let vx = (first ? kick.x : body.vx) * damp;
  let vy = (first ? kick.y : body.vy) * damp;
  if (target !== null && clock >= start) {
    const rate =
      (REFORM_RATE / seconds) *
      smoothstep(start, start + REFORM_RAMP * seconds, clock);
    vx = (target.x - body.x) * rate;
    vy = (target.y - body.y) * rate;
  }
  return { x: body.x + vx * step, y: body.y + vy * step, vx, vy };
}

/**
 * One gather step of one particle: still until its own start, then toward
 * its place at the flight's rate, eased in.
 */
export function stepGather(
  body: Body,
  target: Point,
  clock: number,
  start: number,
  seconds: number,
  step: number,
): Body {
  const rate =
    (GATHER_RATE / seconds) *
    smoothstep(start, start + GATHER_RAMP * seconds, clock);
  const vx = (target.x - body.x) * rate;
  const vy = (target.y - body.y) * rate;
  return { x: body.x + vx * step, y: body.y + vy * step, vx, vy };
}

/**
 * A place nearer the centre than this, in world units at the focus plane,
 * leans to its own way out: the hero's dot holds every parked particle on a
 * disc 0.05 across (simulation.ts DOT_RADIUS), where a particle's angle comes
 * from the same seed as its home, so the way through its place on the disc
 * would send the near homes one way and the far ones another, a lopsided
 * burst. Each particle's own kick angle (CARRY_TRAITS.kick) is even.
 */
export const CENTRE_NEAR = 0.15;

/**
 * The hero dot's own particles, drawn only while a carry moves them, are lit
 * at this share of their light: the whole field leaves the dot at once, and
 * at its full light that burst outshone the dot it came from many times
 * over (headed, 21 Nov 2026). From the same evening a stronger burst than
 * first built (0.35; T7SEN's answer 61).
 */
export const DOT_CARRY_LIGHT = 0.6;

/**
 * The unit vector outward from the centre through a place, leaning by turn
 * radians; a place near the centre leans to its own way (CENTRE_NEAR), and
 * one on the centre itself goes out along it.
 */
export function outwardFrom(
  centre: Point,
  place: Point,
  turn: number,
  own: Point = { x: 1, y: 0 },
): Point {
  const offsetX = place.x - centre.x;
  const offsetY = place.y - centre.y;
  const distance = Math.hypot(offsetX, offsetY);
  const near = 1 - smoothstep(0, CENTRE_NEAR, distance);
  const reach = Math.max(distance, 1e-6);
  let dx = (offsetX / reach) * (1 - near) + own.x * (near + 1e-3);
  let dy = (offsetY / reach) * (1 - near) + own.y * (near + 1e-3);
  const length = Math.hypot(dx, dy) || 1;
  dx /= length;
  dy /= length;
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  return { x: dx * cos - dy * sin, y: dx * sin + dy * cos };
}

/**
 * Where a particle starts a gather from beyond the edges: on the line from
 * the centre through its place, leaning by turn radians, extra past the
 * edge of a frame of these halves (the focus plane's, centred on 0), or
 * past its place where that lies beyond the edge already (a flow line runs
 * past the screen's sides), so it always flies inward to it. own is the
 * particle's own way out, for a place near the centre: the hero dot's
 * particles come in from every side.
 */
export function edgeStart(
  centre: Point,
  place: Point,
  frame: { halfWidth: number; halfHeight: number },
  turn: number,
  extra: number,
  own?: Point,
): Point {
  const way = outwardFrom(centre, place, turn, own);
  // How far along the line the edge on one axis is; a line along the other
  // axis meets it far away, so the nearer edge decides.
  const reach = (half: number, from: number, along: number) => {
    const side = along >= 0 ? 1 : -1;
    return (side * half - from) / (side * Math.max(Math.abs(along), 1e-4));
  };
  const toEdge = Math.min(
    reach(frame.halfWidth, centre.x, way.x),
    reach(frame.halfHeight, centre.y, way.y),
  );
  const toPlace = Math.hypot(place.x - centre.x, place.y - centre.y);
  const along = Math.max(toEdge, toPlace, 0) + extra;
  return { x: centre.x + way.x * along, y: centre.y + way.y * along };
}

/** What a carry leaves the screen with when the next one starts. */
export interface CarryFrom {
  /** The particles' light, as a multiple of the story's. */
  light: number;
  /** The hero dot's light, as a multiple of the story's. */
  hero: number;
  /** The work frame's lattice, likewise. */
  frame: number;
}

/** The field as the story has it: nothing carried. */
export const CARRY_REST: CarryFrom = { light: 1, hero: 1, frame: 1 };
/** A held end, or a gather's start from beyond the edges: all dark. */
export const CARRY_DARK: CarryFrom = { light: 0, hero: 0, frame: 0 };

/** The values the runtime sets for every particle at one moment of a carry. */
export interface CarryMoment {
  kind: (typeof CARRY_KIND)[keyof typeof CARRY_KIND];
  /** The move has reached its length: a scatter or re-form is held, a gather done. */
  done: boolean;
  /**
   * What each particle's own light is multiplied by: the scatter's lift and
   * fade, a re-form's flying particles' fade, and in a gather the light it
   * starts from, which each particle leaves for its own as it flies.
   */
  light: number;
  /** A re-form's title and picture light, as a share of theirs. */
  fade: number;
  hero: number;
  /** What the work frame's lattice and a formed shape's white are multiplied by. */
  frame: number;
  /** The least formed share the halftone's white rule takes. */
  white: number;
}

/** No carry: every value as the story has it. */
export const CARRY_NONE: CarryMoment = {
  kind: CARRY_KIND.none,
  done: true,
  ...CARRY_REST,
  fade: 1,
  white: 0,
};

/** A carry at so many seconds after it began, from what it started from. */
export function carryMoment(
  type: CarryType,
  clock: number,
  from: CarryFrom,
): CarryMoment {
  const seconds = carryLength(type);
  const k = unit(clock / seconds);
  const done = clock >= seconds;
  if (type === "gather") {
    if (done) {
      return { kind: CARRY_KIND.none, done, ...CARRY_REST, fade: 1, white: 0 };
    }
    return {
      kind: CARRY_KIND.gather,
      done,
      light: from.light,
      fade: 1,
      hero: mixed(from.hero, 1, smoothstep(DOT_BACK, 1, k)),
      frame: mixed(from.frame, 1, smoothstep(FRAME_BACK, 1, k)),
      white: 0,
    };
  }
  if (done) {
    return { kind: CARRY_KIND.held, done, ...CARRY_DARK, fade: 0, white: 0 };
  }
  const hero = from.hero * (1 - smoothstep(0, DOT_GONE, k));
  const frame = from.frame * (1 - smoothstep(0, FRAME_GONE, k));
  if (type === "scatter") {
    return {
      kind: CARRY_KIND.scatter,
      done,
      light: from.light * scatterLight(k),
      fade: 0,
      hero,
      frame,
      white: 0,
    };
  }
  const fade = 1 - smoothstep(REFORM_FADE_FROM, 1, k);
  return {
    kind: CARRY_KIND.reform,
    done,
    light: from.light * fade,
    fade,
    hero,
    frame,
    white: smoothstep(REFORM_WHITE_FROM, REFORM_WHITE_TO, k) * fade,
  };
}

/** One particle's carried look, as the vertex stage draws it. */
export interface CarryLook {
  /** What the particle's own light is multiplied by. */
  factor: number;
  /** The light of the point it lands on. */
  point: number;
  /** How far it has taken that light in place of its own. */
  landed: number;
  /** How far its flight bows, as a multiple of its speed turned a quarter. */
  bow: number;
}

/**
 * The carry on one particle at a moment of it (carry-nodes.ts look): its own
 * light while nothing is carried, dark while held. In a re-form one with a
 * point takes the point's light as it lands and one with none fades as it
 * drifts; in a gather each is lit as its own flight starts.
 */
export function carryLook(
  moment: CarryMoment,
  clock: number,
  seconds: number,
  particle: {
    delay: number;
    /** From -1 to 1, the side its flight bows to. */
    arc: number;
    inDot: boolean;
    target: TargetClass;
  },
  lights: { title: number; picture: number },
): CarryLook {
  const { kind, light, fade } = moment;
  if (kind === CARRY_KIND.none) {
    return { factor: 1, point: 0, landed: 0, bow: 0 };
  }
  const own = particle.inDot ? DOT_CARRY_LIGHT : 1;
  if (kind === CARRY_KIND.scatter) {
    return { factor: light * own, point: 0, landed: 0, bow: 0 };
  }
  if (kind === CARRY_KIND.reform) {
    const since = clock - reformStart(particle.delay, seconds);
    const { target } = particle;
    if (target === null) {
      const drifting = 1 - smoothstep(0, seconds * REFORM_DRIFT_FADE, since);
      return {
        factor: drifting * light * own,
        point: lights.title * fade,
        landed: 0,
        bow: 0,
      };
    }
    return {
      factor: light * own,
      point: lights[target] * fade,
      landed: smoothstep(0, seconds * REFORM_LIGHT_LAND, since),
      bow:
        (particle.arc * REFORM_ARC * bow(since, seconds * REFORM_ARC_SPAN)) /
        (REFORM_RATE / seconds),
    };
  }
  if (kind === CARRY_KIND.gather) {
    const since = clock - gatherStart(particle.delay, particle.inDot, seconds);
    return {
      factor:
        mixed(light, 1, smoothstep(0, seconds * GATHER_FADE_IN, since)) * own,
      point: 0,
      landed: 0,
      bow:
        (particle.arc * GATHER_ARC * bow(since, seconds * GATHER_ARC_SPAN)) /
        (GATHER_RATE / seconds),
    };
  }
  return { factor: 0, point: 0, landed: 0, bow: 0 };
}

/** What a carry under way leaves the next one to start from. */
export function carryFrom(moment: CarryMoment): CarryFrom {
  return {
    light: moment.kind === CARRY_KIND.gather ? 1 : moment.light,
    hero: moment.hero,
    frame: moment.frame,
  };
}

/**
 * The scatter's centre: the hero's dot while its light (halftone-rules
 * heroLight) is above DOT_CENTRE_LIGHT, else the middle of the screen.
 */
export function carryCentre(dot: Point, dotLight: number): Point {
  return dotLight > DOT_CENTRE_LIGHT ? { x: dot.x, y: dot.y } : { x: 0, y: 0 };
}

// The targets of a re-form, sampled on the CPU when it starts and packed
// into a float texture the compute node reads with textureLoad.
export const TARGET_WIDTH = 1024;
export const TARGET_ROWS = 16;
export const TARGET_CAPACITY = TARGET_WIDTH * TARGET_ROWS;
/** A title's letters are sampled every this many CSS pixels; a picture's grid every this. */
export const TITLE_STEP_PX = 2;
export const PICTURE_STEP_PX = 4;
/** A pixel of the drawn title counts as letter from this alpha up. */
export const LETTER_ALPHA = 128;
/** The most lines, characters a line and characters of font a title may send. */
export const MAX_LINES = 4;
export const MAX_TEXT = 200;
export const MAX_FONT = 200;
/** A lit title or picture is never dimmer than this. */
const MIN_LIGHT = 0.02;

function finiteStage(stage: unknown): Stage | null {
  if (typeof stage !== "object" || stage === null) return null;
  const { x, y, halfWidth, halfHeight } = stage as Record<string, unknown>;
  if (
    typeof x !== "number" ||
    typeof y !== "number" ||
    typeof halfWidth !== "number" ||
    typeof halfHeight !== "number" ||
    ![x, y, halfWidth, halfHeight].every(Number.isFinite) ||
    !(halfWidth > 0) ||
    !(halfHeight > 0)
  ) {
    return null;
  }
  return { x, y, halfWidth, halfHeight };
}

/**
 * A move as the page sent it, made safe: copied, its lines cut to
 * MAX_LINES with empty or broken ones dropped, a picture with no size taken
 * as none. undefined for something that is not a move at all, which the
 * runtime ignores.
 */
export function cleanCarry(move: unknown): CarryMove | null | undefined {
  if (move === null) return null;
  if (typeof move !== "object") return undefined;
  const { type } = move as { type?: unknown };
  if (type === "scatter" || type === "gather") return { type };
  if (type !== "reform") return undefined;
  const { title, picture } = move as { title?: unknown; picture?: unknown };
  const lines: CarryLine[] = [];
  let font = "";
  if (typeof title === "object" && title !== null) {
    const sent = title as { lines?: unknown; font?: unknown };
    if (typeof sent.font === "string") font = sent.font.slice(0, MAX_FONT);
    const given = Array.isArray(sent.lines) ? (sent.lines as unknown[]) : [];
    for (const line of given) {
      if (lines.length >= MAX_LINES) break;
      if (typeof line !== "object" || line === null) continue;
      const { text, stage } = line as { text?: unknown; stage?: unknown };
      const box = finiteStage(stage);
      if (typeof text !== "string" || box === null) continue;
      const words = text.trim().slice(0, MAX_TEXT);
      if (words === "") continue;
      lines.push({ text: words, stage: box });
    }
  }
  return {
    type,
    title: { lines, font },
    picture: finiteStage(picture),
  };
}

/** A stage as a box in CSS pixels from the canvas's top start corner, y down. */
export function boxOf(
  stage: Stage,
  cssWidth: number,
  cssHeight: number,
): { left: number; top: number; width: number; height: number } {
  return {
    left: ((stage.x - stage.halfWidth + 1) / 2) * cssWidth,
    top: ((1 - stage.y - stage.halfHeight) / 2) * cssHeight,
    width: stage.halfWidth * cssWidth,
    height: stage.halfHeight * cssHeight,
  };
}

/**
 * How a line drawn at the page's font fits its box: the scale that makes its
 * advance and its font's height fit inside the box, keeping its shape, and
 * where to draw it so it is centred there.
 */
export function fitLine(
  metrics: { advance: number; ascent: number; descent: number },
  box: { width: number; height: number },
): { scale: number; x: number; baseline: number } {
  const advance = Math.max(metrics.advance, 1e-3);
  const tall = Math.max(metrics.ascent + metrics.descent, 1e-3);
  const scale = Math.max(Math.min(box.width / advance, box.height / tall), 0);
  return {
    scale,
    x: (box.width - advance * scale) / 2,
    baseline: (box.height - tall * scale) / 2 + metrics.ascent * scale,
  };
}

/**
 * The letter pixels of a drawn line, every step pixels: RGBA data of a
 * canvas width by height, its alpha read, and each kept pixel's centre moved
 * by left and top into the screen's CSS pixels, as x, y pairs.
 */
export function alphaPoints(
  rgba: ArrayLike<number>,
  width: number,
  height: number,
  step: number,
  left: number,
  top: number,
): number[] {
  const points: number[] = [];
  const stride = Math.max(1, Math.floor(step));
  for (let y = 0; y < height; y += stride) {
    for (let x = 0; x < width; x += stride) {
      if ((rgba[(y * width + x) * 4 + 3] ?? 0) >= LETTER_ALPHA) {
        points.push(left + x + 0.5, top + y + 0.5);
      }
    }
  }
  return points;
}

/**
 * The picture's filled dot grid: a point every step CSS pixels inside its
 * box, cut to the screen, as x, y pairs in CSS pixels.
 */
export function pictureGrid(
  stage: Stage,
  cssWidth: number,
  cssHeight: number,
  step: number,
): number[] {
  const box = boxOf(stage, cssWidth, cssHeight);
  const left = Math.max(box.left, 0);
  const top = Math.max(box.top, 0);
  const right = Math.min(box.left + box.width, cssWidth);
  const bottom = Math.min(box.top + box.height, cssHeight);
  const points: number[] = [];
  const stride = Math.max(1, step);
  for (let y = top + stride / 2; y < bottom; y += stride) {
    for (let x = left + stride / 2; x < right; x += stride) {
      points.push(x, y);
    }
  }
  return points;
}

/**
 * The picture's grid and its step: PICTURE_STEP_PX, or wider where the part
 * of the picture on the screen has more points than the texture has room for
 * beside the title's (a tall window). Dropping points from a finer grid
 * instead would leave uneven bands.
 */
export function fitPicture(
  stage: Stage,
  cssWidth: number,
  cssHeight: number,
  titlePoints: number,
  capacity: number = TARGET_CAPACITY,
): { points: number[]; step: number } {
  const room =
    capacity - Math.min(Math.ceil(titlePoints), Math.floor(capacity / 2));
  let step = PICTURE_STEP_PX;
  let points = pictureGrid(stage, cssWidth, cssHeight, step);
  while (points.length / 2 > room) {
    step *= Math.max(Math.sqrt(points.length / 2 / room), 1.01);
    points = pictureGrid(stage, cssWidth, cssHeight, step);
  }
  return { points, step };
}

/** An even subset of count pairs from a list of x, y pairs. */
function evenPairs(pairs: readonly number[], count: number): number[] {
  const total = Math.floor(pairs.length / 2);
  if (count >= total) return pairs.slice(0, total * 2);
  const out: number[] = [];
  for (let index = 0; index < count; index += 1) {
    const at = Math.floor((index * total) / count) * 2;
    out.push(pairs[at] ?? 0, pairs[at + 1] ?? 0);
  }
  return out;
}

/**
 * The texture data of a re-form's targets: the title's points first, then
 * the picture's, each texel x and y in normalised device coordinates and the
 * half size of the share round it a landing particle may fall in (half its
 * sampling step, on each axis). Over the capacity, each keeps an even
 * subset: the title at least half, the picture what it leaves (fitPicture
 * sends a picture that fits).
 */
export function packTargets(
  title: readonly number[],
  picture: readonly number[],
  cssWidth: number,
  cssHeight: number,
  {
    capacity = TARGET_CAPACITY,
    pictureStep = PICTURE_STEP_PX,
  }: { capacity?: number; pictureStep?: number } = {},
): { data: Float32Array; titleCount: number; pictureCount: number } {
  const titleTotal = Math.floor(title.length / 2);
  const pictureTotal = Math.floor(picture.length / 2);
  const titleCount = Math.min(
    titleTotal,
    Math.max(Math.floor(capacity / 2), capacity - pictureTotal),
  );
  const pictureCount = Math.min(pictureTotal, capacity - titleCount);
  const data = new Float32Array(capacity * 4);
  const width = Math.max(cssWidth, 1);
  const height = Math.max(cssHeight, 1);
  const write = (
    pairs: readonly number[],
    count: number,
    offset: number,
    step: number,
  ) => {
    const kept = evenPairs(pairs, count);
    for (let index = 0; index < count; index += 1) {
      const at = (offset + index) * 4;
      data[at] = ((kept[index * 2] ?? 0) / width) * 2 - 1;
      data[at + 1] = 1 - ((kept[index * 2 + 1] ?? 0) / height) * 2;
      data[at + 2] = step / width;
      data[at + 3] = step / height;
    }
  };
  write(title, titleCount, 0, TITLE_STEP_PX);
  write(picture, pictureCount, titleCount, pictureStep);
  return { data, titleCount, pictureCount };
}

/** The share of the screen points sampled every step pixels cover. */
export function areaShare(
  points: number,
  step: number,
  cssWidth: number,
  cssHeight: number,
): number {
  const screen = Math.max(cssWidth, 1) * Math.max(cssHeight, 1);
  return (Math.max(points, 0) * step * step) / screen;
}

/**
 * The light of one particle that has landed in the title or the picture, so
 * that its cells reach TITLE_TONE or PICTURE_TONE whatever the particle
 * count (halftone-rules.ts densityScale): its class's share of the
 * particles packed into its share of the screen, as halftoneLight packs a
 * formation.
 */
export function carryLights(
  titleArea: number,
  pictureArea: number,
): { title: number; picture: number } {
  const light = (tone: number, area: number, share: number) => {
    const covered = Number.isFinite(area) ? Math.max(area, 0) : 0;
    return Math.min(
      Math.max(
        (tone * covered * ON_SCREEN) / (share * AMBIENT_TONE),
        MIN_LIGHT,
      ),
      1,
    );
  };
  return {
    title: light(TITLE_TONE, titleArea, TITLE_SHARE),
    picture: light(PICTURE_TONE, pictureArea, PICTURE_SHARE),
  };
}
