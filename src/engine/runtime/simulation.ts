import {
  Fn,
  If,
  Loop,
  abs,
  cos,
  float,
  floor,
  fract,
  instanceIndex,
  instancedArray,
  int,
  ivec2,
  max,
  mix,
  mx_noise_vec3,
  sin,
  smoothstep,
  sqrt,
  step,
  textureLoad,
  uniform,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import { Vector2, Vector3, type DataTexture, type Node } from "three/webgpu";

import type { ShapeId } from "../story";
import { ATLAS_WIDTH, POINTS_PER_SHAPE, ROWS_PER_SHAPE } from "./atlas";
import { createCarryNodes } from "./carry-nodes";
import {
  CHUNK_HASH,
  CHUNK_SCATTER,
  CHUNK_SOFT,
  EGG_DRAG,
  FALL_FLOOR,
  FALL_GRAVITY,
  FALL_REST_DRAG,
  LET_GO_ORDER,
  LET_GO_SOFT,
  EGG_RECALL_DRAG,
  EGG_RECALL_PULL,
  RAIN_APEX_OWN,
  RAIN_COLUMNS,
  RAIN_FALL,
  RAIN_HANG,
  RAIN_HASHES,
  RAIN_HASH_SCALE,
  RAIN_HIGH,
  RAIN_LIT_IN,
  RAIN_LIT_OUT,
  RAIN_LOW,
  RAIN_PACE_OWN,
  RAIN_RISE_MAX,
  RAIN_RISE_MIN,
  RAIN_SCATTER,
  RAIN_START_SPREAD,
  RAIN_STILL,
  type EggFrame,
  type Levels,
} from "./eggs";
import { FIELD_MARGIN } from "./halftone-rules";
import {
  FLOW_DEPTH,
  FLOW_FROM,
  FLOW_LINES,
  FLOW_PERIOD,
  FLOW_REACH,
  FLOW_RELEASE_DONE,
  FLOW_SHARE,
  FLOW_WIDTH,
  MARK_LET_GO_SOFT,
  openLineNearest,
  openLineSide,
  orbitAxes,
  SHEET_FIT,
  SKY_DIM,
  SKY_FORMED_SHARE,
  SKY_LINE_TRIES,
  SKY_STAR_SHARE,
  SKY_STAR_TRIES,
  STRANDS,
  STRANDS_CENTRE,
  STRANDS_REACH,
  STRAND_THICKNESS,
  TRAITS,
  flowClockStep,
  shareStarts,
  type StoryTargets,
} from "./story";
import {
  RIPPLE_FADE_FROM,
  RIPPLE_LIFT,
  RIPPLE_PUSH,
  RIPPLE_REACH,
  RIPPLE_SECONDS,
  RIPPLE_WIDTH,
} from "./ripple";
import {
  SKY_HOVER_LIGHT,
  SKY_PICKS,
  SKY_TEXTURE_WIDTH,
  type SkyField,
} from "./sky-field";

// The ambient field: every particle has a home inside the camera's view and
// wanders around it on a slow noise flow. Most particles (story.ts,
// FLOW_SHARE) leave their noise homes for the flow lines once the bloom's
// release is complete; the rest stay as the sparse backdrop.
const FIELD_DEPTH = 1.5;
const HOME_PULL = 0.35;
const NOISE_FREQUENCY = 0.9;
const NOISE_SPEED = 0.12;
const NOISE_FORCE = 0.25;
const DRAG_PER_SECOND = 1.8;
const POINTER_SOFTENING = 0.1;
// A particle far from its target is called back harder, so the field comes
// back from a formation in about a second instead of drifting home for
// several. The field's own wander stays inside RECALL_NEAR, where the recall
// adds nothing, so the ambient flow keeps HOME_PULL and DRAG_PER_SECOND.
const RECALL_NEAR = 1;
const RECALL_FAR = 2.5;
const RECALL_PULL = 2.4;
// Past critical damping for that pull, so a recalled particle never
// overshoots its home: overshoots bunch into bright rings as particles turn.
const RECALL_DRAG = 2.2;

// A particle on a flow line is held close to its moving place on the line,
// so the line stays a thin dotted curve; the drag is past critical damping
// for the pull, and it keeps a little of the noise so the line still
// breathes. Its place moves slowly enough that it trails it only along the
// line, where a lag does not show.
const FLOW_PULL = 4;
const FLOW_DRAG = 4.2;
const FLOW_NOISE = 0.35;

// A formation holds its shape against the noise; the drag keeps the spring
// from ringing. index.ts follows a moving stage with the same spring.
export const FORM_PULL = 9;
export const FORM_DRAG = 5.5;
// A formed shape keeps this share of the noise, so it still breathes.
const FORM_NOISE = 0.5;

// The hero's dot: a disc at the dot's stage that holds every particle the
// bloom has not let go. Its radius breathes with the pulse.
export const DOT_RADIUS = 0.05;
const DOT_PULSE_RADIUS = 0.1;
const DOT_PULL = 14;
const DOT_DRAG = 7.5;

// A released particle leaves the dot while the release passes its rank, the
// distance of its home from the dot; this is how wide that pass is.
const RELEASE_SOFTNESS = 0.15;

// Shapes are flat; their depth only keeps them from looking printed. More
// depth shows as streaks toward the centre, from the perspective.
const SHAPE_DEPTH = 0.04;
const SHEET_DEPTH = 0.04;
const LINE_DEPTH = 0.04;
// Between two of the atlas's points, in the sample space of -1 to 1.
const SHAPE_JITTER = 0.012;
// The rim of the making-of sheet: its outer share of each half size.
const SHEET_RIM = 0.06;

export interface View {
  /** Half the width of the frame at the camera's focus plane, in world units. */
  halfWidth: number;
  halfHeight: number;
  cameraDistance: number;
}

// A fixed seed, so every run starts from the same field and a captured
// still can be made again.
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/** Three numbers per particle, each from -1 to 1. */
function particleSeeds(count: number): Float32Array {
  const random = seededRandom(1);
  const data = new Float32Array(count * 3);
  for (let index = 0; index < data.length; index += 1) {
    data[index] = random() * 2 - 1;
  }
  return data;
}

// The same home the compute node builds below, so the field fills the frame
// from its first frame.
function homePositions(seeds: Float32Array, view: View): Float32Array {
  const data = new Float32Array(seeds.length);
  for (let index = 0; index < seeds.length; index += 3) {
    const depth = (seeds[index + 2] ?? 0) * FIELD_DEPTH;
    const spread =
      ((view.cameraDistance - depth) / view.cameraDistance) * FIELD_MARGIN;
    data[index] = (seeds[index] ?? 0) * view.halfWidth * spread;
    data[index + 1] = (seeds[index + 1] ?? 0) * view.halfHeight * spread;
    data[index + 2] = depth;
  }
  return data;
}

/**
 * A particle's noise home in the ambient field, from its seed. Homes fan
 * out with distance from the camera, so the field fills the view at every
 * depth. The backdrop stays on it; a flow particle stays on it until the
 * bloom's release is complete, so the material can measure the bloom by it.
 */
export function homeFor(
  seed: Node<"vec3">,
  frame: Node<"vec2">,
  cameraDistance: number,
) {
  const depth = seed.z.mul(FIELD_DEPTH);
  const spread = depth.div(-cameraDistance).add(1).mul(FIELD_MARGIN);
  return vec3(seed.xy.mul(frame).mul(spread), depth);
}

/**
 * How far one particle has been let go of the dot, 0 to 1, from its seed and
 * the release. The compute node and the material both read it, so a particle
 * is seen exactly while it is free. Particles leave in order of how far their
 * home is from the dot (dotSeed, the dot in the seeds' own -1 to 1 square),
 * and rankScale makes the farthest corner 1 (story.ts, releaseRankScale).
 */
export function releasedFor(
  seed: Node<"vec3">,
  release: Node<"float">,
  dotSeed: Node<"vec2">,
  rankScale: Node<"float">,
) {
  const rank = seed.xy.sub(dotSeed).length().mul(rankScale).min(1);
  const start = rank.mul(1 - RELEASE_SOFTNESS);
  return smoothstep(start, start.add(RELEASE_SOFTNESS), release);
}

/**
 * A particle's point in one shape of the atlas: x and y in the sample space,
 * its edge weight for the rim light, and its layer's weight (1 for the
 * front layer). The point comes from the particle's own index, so a few
 * thousand points serve every particle; the compute node and the material
 * read the same texel.
 */
function shapeTexel(atlas: DataTexture, shape: Node<"float"> | Node<"int">) {
  const point = int(instanceIndex).mod(int(POINTS_PER_SHAPE));
  const column = point.mod(int(ATLAS_WIDTH));
  const row = point.div(int(ATLAS_WIDTH));
  return textureLoad(
    atlas,
    ivec2(column, row.add(int(shape).mul(int(ROWS_PER_SHAPE)))),
  );
}

/** One of a particle's own random numbers (story.ts, TRAITS and trait). */
function traitOf(
  mixes: readonly [number, number, number],
  seed: Node<"vec3">,
): Node<"float"> {
  return fract(
    seed.x.mul(mixes[0]).add(seed.y.mul(mixes[1])).add(seed.z.mul(mixes[2])),
  );
}

/**
 * Which share a number falls in, as a whole number held in a float: how
 * many of the starts after the first it has reached (story.ts, chooseShare).
 */
function chosen(starts: readonly number[], value: Node<"float">) {
  let index: Node<"float"> = float(0);
  for (const start of starts.slice(1)) index = index.add(step(start, value));
  return index;
}

/**
 * A table read at a whole number held in a float. Built from steps, so it
 * needs no array indexing and reads the same in WGSL and in GLSL.
 */
function lookup(values: readonly number[], index: Node<"float">) {
  let out: Node<"float"> = float(values[0] ?? 0);
  for (let at = 1; at < values.length; at += 1) {
    const change = (values[at] ?? 0) - (values[at - 1] ?? 0);
    if (change !== 0) out = out.add(step(at - 0.5, index).mul(change));
  }
  return out;
}

const LINE_STARTS = shareStarts(FLOW_LINES.map((line) => line.share));
const STRAND_STARTS = shareStarts(STRANDS.map((strand) => strand.share));
const TAU = 2 * Math.PI;
// A particle's seeded picks of a star or a line step by the golden ratio
// from its own start, so its picks are spread and the same on every frame.
const GOLDEN = 0.6180339887;
// A line particle keeps off the stars at its ends by this share of the line.
const SKY_LINE_GAP = 0.08;
// A star's particles spread over this many CSS pixels, more for a bright one.
const STAR_SPREAD_PX = 0.8;
const STAR_SPREAD_LIGHT_PX = 0.9;

/** A line's number from the table, read at the particle's line. */
function lineValue(
  read: (line: (typeof FLOW_LINES)[number]) => number,
  line: Node<"float">,
) {
  return lookup(FLOW_LINES.map(read), line);
}

/** What a particle is from its seed alone: the same on every frame. */
function traitsFor(seed: Node<"vec3">) {
  const pick = traitOf(TRAITS.pick, seed);
  return {
    pick,
    along: traitOf(TRAITS.along, seed),
    // Two even numbers added make a peaked spread from -1 to 1, so a line
    // has a dense core and a few strays.
    across: traitOf(TRAITS.acrossA, seed)
      .add(traitOf(TRAITS.acrossB, seed))
      .sub(1),
    keepPick: traitOf(TRAITS.keep, seed),
    letGo: traitOf(TRAITS.egg, seed),
    isFlow: float(1).sub(step(FLOW_SHARE, pick)),
    line: chosen(LINE_STARTS, pick.div(FLOW_SHARE)),
    strand: chosen(STRAND_STARTS, pick),
    // The contact sky (story.ts, SKY_STAR_SHARE): a star, a line or dust.
    skyBase: traitOf(TRAITS.skyTry, seed),
    isStar: float(1).sub(step(SKY_STAR_SHARE, traitOf(TRAITS.sky, seed))),
    isSkyLine: step(SKY_STAR_SHARE, traitOf(TRAITS.sky, seed)).mul(
      float(1).sub(step(SKY_FORMED_SHARE, traitOf(TRAITS.sky, seed))),
    ),
    // Two peaked numbers from -1 to 1 for a star's spread.
    spreadX: traitOf([5.11, 83.3, 27.9], seed)
      .add(traitOf([71.9, 9.7, 44.1], seed))
      .sub(1),
    spreadY: traitOf([33.7, 51.3, 2.9], seed)
      .add(traitOf([12.1, 39.7, 88.3], seed))
      .sub(1),
  };
}

export function createSimulation(
  count: number,
  view: View,
  atlas: DataTexture,
  sky: SkyField,
) {
  const seedData = particleSeeds(count);

  // Every buffer comes from instancedArray: on WebGL2 instanceIndex is the
  // particle's index only then (three r187, WebGLBackend.compute).
  const positions = instancedArray(homePositions(seedData, view), "vec3");
  const velocities = instancedArray(count, "vec3");
  const seeds = instancedArray(seedData, "vec3").toReadOnly();

  const stepSeconds = uniform(0);
  const elapsedSeconds = uniform(0);
  const frame = uniform(new Vector2(view.halfWidth, view.halfHeight));
  // The field chapter's ellipse, its half axes in world units (story.ts
  // orbitAxes): the runtime sets them for the wordmark on every resize.
  const firstOrbit = orbitAxes(view);
  const orbit = uniform(new Vector2(firstOrbit.a, firstOrbit.b));
  // How far the open lines keep from the middle to clear the wordmark
  // (story.ts openLineClear), set with the ellipse; 0 moves none.
  const lineClear = uniform(0);
  const pointer = uniform(new Vector3());
  const pointerStrength = uniform(0);
  // 1 for one step puts every particle on its target with no speed. A still
  // frame uses it to fit a frame whose shape has changed, and a runtime uses
  // it to start where the story already is; done here, on the particle's own
  // index, it needs no upload and works on both backends.
  const reseat = uniform(0);

  // The story (runtime/story.ts), set by applyTargets. Shape indices are
  // atlas row bands, held as floats and read as integers.
  const release = uniform(1);
  const shapeFrom = uniform(0);
  const shapeTo = uniform(0);
  const shapeMix = uniform(0);
  const shapeScaleFrom = uniform(1);
  const shapeScaleTo = uniform(1);
  const shapeWeight = uniform(0);
  // How far the making-of's mark has let go, 0 to 1 (story.ts, markKept).
  const shapeLoose = uniform(0);
  const sheetWeight = uniform(0);
  const strandsWeight = uniform(0);
  const skyWeight = uniform(0);
  // How many constellation lines the sky texture holds, and world units in
  // a CSS pixel at the focus plane, for a star's spread.
  const skySegments = uniform(sky.segmentCount);
  const skyPixel = uniform(0.002);
  const keep = uniform(0);
  const noiseLevel = uniform(1);
  // The flow clock (story.ts, flowClockStep) and how far it ran in the last
  // step, which tells each particle whether its line wrapped.
  const flowClock = uniform(0);
  const flowDelta = uniform(0);
  // The depth of the camera's focus plane, where the dot and the
  // formations sit while the camera pushes.
  const focusZ = uniform(0);
  // -1 to 1 from the elapsed time; 0 while the field is a still.
  const pulse = uniform(0);
  // Where the page puts the dot, and the centre of the formation's stage
  // (types.ts, Stage), in world units at the focus plane; the dot also in
  // the seeds' square, for the order in which the bloom lets particles go.
  const dotCentre = uniform(new Vector2());
  // How many times its size the dot's disc is (story.ts, dotSwell).
  const dotSwell = uniform(1);
  const dotSeed = uniform(new Vector2());
  const rankScale = uniform(Math.SQRT1_2);
  const shapeCentre = uniform(new Vector2());
  // An easter egg as eggs.ts eggFrame gives it, and the atlas band and scale
  // of its formation, which sits at the middle of the screen: all at rest
  // while none plays, so the field is the story's alone.
  const eggForm = uniform(0);
  const eggFree = uniform(0);
  const eggGravity = uniform(0);
  const eggLoose = uniform(0);
  const eggTrail = uniform(0);
  const eggKeep = uniform(0);
  const eggRecall = uniform(0);
  const eggShown = uniform(0);
  const eggRain = uniform(0);
  const eggShape = uniform(0);
  const eggScale = uniform(1);
  // How far a particle's height in the egg's shape sets when it lets go
  // (eggs.ts letGoShare), and 1 over the shape's height in sample space.
  const eggOrder = uniform(0);
  const eggRank = uniform(0);
  // The size of the pieces the shape breaks into, in sample space, 0 for
  // none (eggs.ts chunkOf).
  const eggChunk = uniform(0);
  // The about strands' answer to the sound (eggs.ts, strandLifts and
  // stepPhases): each strand's amplitude as a multiple of the one drawn, and
  // its wave's phase, one component per strand in STRANDS order.
  const strandLift = uniform(new Vector3(1, 1, 1));
  const strandPhase = uniform(new Vector3());
  // Seconds since the ripple began (ripple.ts); 0 while none plays, when the
  // field is the story's alone.
  const rippleSeconds = uniform(0);
  // The carry (carry.ts): its uniforms, its targets' texture and its rules,
  // all at rest while none plays.
  const carry = createCarryNodes(frame, focusZ, view.cameraDistance);

  const texelAt = (texture: DataTexture, index: Node<"int">) =>
    textureLoad(
      texture,
      ivec2(
        index.mod(int(SKY_TEXTURE_WIDTH)),
        index.div(int(SKY_TEXTURE_WIDTH)),
      ),
    );

  /**
   * A star particle's star: seeded picks from the pick table, the first in view
   * kept on every step (story.ts, SKY_STAR_TRIES). x and y its place at the
   * focus plane, z its light (0 when none was in view), w its boost. It runs
   * only while the sky shows and only for a star particle, so the loop costs
   * nothing elsewhere.
   */
  const starFor = (traits: ReturnType<typeof traitsFor>) =>
    Fn(() => {
      const found = vec4(0, 0, 0, 0).toVar();
      If(skyWeight.greaterThan(0).and(traits.isStar.greaterThan(0)), () => {
        Loop(SKY_STAR_TRIES, ({ i }) => {
          If(found.z.equal(0), () => {
            const pick = fract(traits.skyBase.add(float(i).mul(GOLDEN)));
            // pick is under 1, so the entry is under SKY_PICKS.
            const entry = int(pick.mul(SKY_PICKS));
            const star = int(texelAt(sky.picks, entry).x);
            const texel = texelAt(sky.stars, star);
            If(texel.z.greaterThan(0), () => {
              found.assign(texel);
            });
          });
        });
      });
      return found;
    })();

  /**
   * A line particle's place on a constellation line in view (SKY_LINE_TRIES
   * picks), and its light: the traced light where along is inside the part
   * the letters have drawn, the pointer's inside the part it shows, the
   * brighter where both are. w is 1 when a line was in view.
   */
  const lineFor = (traits: ReturnType<typeof traitsFor>) =>
    Fn(() => {
      const chosenLine = float(-1).toVar();
      const info = vec4(0, 0, 0, 0).toVar();
      If(skyWeight.greaterThan(0).and(traits.isSkyLine.greaterThan(0)), () => {
        Loop(SKY_LINE_TRIES, ({ i }) => {
          If(chosenLine.lessThan(0), () => {
            const pick = fract(traits.skyBase.add(float(i).mul(GOLDEN)));
            const segment = int(pick.mul(skySegments));
            const texel = texelAt(sky.segments, segment.mul(2).add(1));
            If(texel.x.greaterThan(0), () => {
              chosenLine.assign(float(segment));
              info.assign(texel);
            });
          });
        });
      });
      const ends = texelAt(sky.segments, int(chosenLine.max(0)).mul(2));
      const along = traits.along.mul(1 - 2 * SKY_LINE_GAP).add(SKY_LINE_GAP);
      const place = mix(ends.xy, ends.zw, along);
      const hovered = traits.along
        .lessThan(info.z)
        .select(float(SKY_HOVER_LIGHT), 0);
      const tracing = traits.along.lessThan(info.w).select(info.y, 0);
      const light = hovered.max(tracing);
      return vec4(place, light, step(0, chosenLine));
    })();

  /** Whether a particle's star or line is in view, from its two picks. */
  const skyFoundFor = (
    traits: ReturnType<typeof traitsFor>,
    star: Node<"vec4">,
    line: Node<"vec4">,
  ) => traits.isStar.mul(step(1e-6, star.z)).add(traits.isSkyLine.mul(line.w));

  /**
   * How much of each formation a particle takes, and whether its line
   * keeps it out of them: a kept particle streams on through a formation.
   * skyFound is 1 for a star or line particle with its star or line in view.
   * The making-of's mark lets go of each particle at its own moment (story.ts,
   * markKept).
   */
  const formsFor = (
    traits: ReturnType<typeof traitsFor>,
    skyFound: Node<"float">,
  ) => {
    const kept = traits.isFlow
      .mul(lineValue((line) => line.keeps, traits.line))
      .mul(float(1).sub(step(keep, traits.keepPick)));
    const free = float(1).sub(kept);
    const goes = traits.letGo.mul(1 - MARK_LET_GO_SOFT);
    const held = smoothstep(
      goes,
      goes.add(MARK_LET_GO_SOFT),
      shapeLoose,
    ).oneMinus();
    const shape = shapeWeight.mul(free).mul(held);
    const sheet = sheetWeight.mul(free);
    const strands = strandsWeight.mul(free);
    const skyForm = skyWeight.mul(free).mul(skyFound);
    return {
      shape,
      sheet,
      strands,
      sky: skyForm,
      form: shape.add(sheet).add(strands).add(skyForm).min(1),
    };
  };

  /**
   * A particle's share of an easter egg (eggs.ts, letGoShare): free, how far
   * it has let go, at its own moment along the clock, which its height in the
   * egg's shape (its texel's y) moves earlier near the bottom; part, how much
   * of the egg's formation it takes; kept, how much of the formation's look
   * it keeps once let go (EggFrame keep). All 0 while no egg plays. With
   * pieces (eggChunk), the trait and the height are its piece's, from its
   * texel alone (eggs.ts chunkOf), so a piece lets go whole.
   */
  const eggFor = (seed: Node<"vec3">, texel: Node<"vec4">) => {
    const own = traitOf(TRAITS.egg, seed);
    const size = eggChunk.max(0.01);
    const cell = floor(texel.xy.div(size));
    const pieceTrait = fract(
      sin(cell.x.mul(CHUNK_HASH.column).add(cell.y.mul(CHUNK_HASH.row))).mul(
        CHUNK_HASH.scale,
      ),
    );
    const inPieces = step(1e-6, eggChunk);
    const trait = mix(own, mix(pieceTrait, own, CHUNK_SCATTER), inPieces);
    const height = mix(texel.y, cell.y.add(0.5).mul(size), inPieces);
    const rank = height.mul(eggRank).add(0.5).clamp(0, 1);
    const soft = mix(float(LET_GO_SOFT), float(CHUNK_SOFT), inPieces);
    const start = mix(trait, rank, eggOrder).mul(soft.oneMinus());
    const free = smoothstep(start, start.add(soft), eggFree);
    return {
      free,
      part: eggForm.mul(free.oneMinus()),
      kept: free.mul(eggKeep),
    };
  };

  /**
   * A particle's texel of the egg's formation, read only while one forms, so
   * the field pays nothing for it otherwise.
   */
  const eggTexel = () =>
    Fn(() => {
      const texel = vec4(0, 0, 0, 0).toVar();
      If(eggForm.greaterThan(0), () => {
        texel.assign(shapeTexel(atlas, eggShape));
      });
      return texel;
    })();

  /** A strand's own value of a vec3 uniform, one component per strand. */
  const perStrand = (values: Node<"vec3">, strand: Node<"float">) =>
    mix(
      mix(values.x, values.y, step(0.5, strand)),
      values.z,
      step(1.5, strand),
    );

  /** How far the flow lines have taken over from the noise homes. */
  const flowIn = smoothstep(FLOW_FROM, FLOW_RELEASE_DONE, release);

  /** A place along a line at a clock: 0 to 1, from the particle's own along. */
  const placeAt = (
    traits: ReturnType<typeof traitsFor>,
    clock: Node<"float">,
  ) =>
    fract(
      traits.along.add(
        clock.mul(lineValue((line) => line.passes / FLOW_PERIOD, traits.line)),
      ),
    );

  /** A particle's place on its flow line, in world units. */
  const flowHomeFor = (
    seed: Node<"vec3">,
    traits: ReturnType<typeof traitsFor>,
    place: Node<"float">,
  ) => {
    const { line, across } = traits;
    const width = frame.x.min(frame.y).mul(FLOW_WIDTH);
    const wave = (index: 0 | 1, at: Node<"float">) =>
      sin(
        at
          .mul(lineValue((entry) => entry.waves[index].frequency, line))
          .add(lineValue((entry) => entry.waves[index].phase, line))
          .add(
            flowClock.mul(
              lineValue(
                (entry) => (TAU * entry.waves[index].drift) / FLOW_PERIOD,
                line,
              ),
            ),
          ),
      ).mul(lineValue((entry) => entry.waves[index].amplitude, line));

    // An open line runs across the frame and past both sides, and steps
    // aside for the wordmark on a wide one (story.ts, openLineShift).
    const x = place.mul(2).sub(1).mul(FLOW_REACH);
    const shift = lineValue(openLineSide, line).mul(
      max(0, lineClear.sub(lineValue(openLineNearest, line))),
    );
    const y = lineValue((entry) => entry.centre, line)
      .add(shift)
      .add(wave(0, x))
      .add(wave(1, x));
    const depth = seed.z.mul(FLOW_DEPTH);
    const spread = depth.div(-view.cameraDistance).add(1);
    const open = vec3(
      x.mul(frame.x).mul(spread),
      y.mul(frame.y).mul(spread).add(across.mul(width)),
      depth,
    );

    // The ellipse closes round the formation's stage, at the focus plane,
    // its half axes the runtime's for this frame (story.ts, orbitAxes).
    const angle = place.mul(TAU);
    const radial = vec2(cos(angle), sin(angle));
    const a = orbit.x;
    const b = orbit.y;
    const wobble = wave(0, angle).add(1);
    const ellipse = vec3(
      radial
        .mul(vec2(a, b))
        .mul(wobble)
        .add(radial.mul(across.mul(width)))
        .add(shapeCentre),
      focusZ.add(seed.z.mul(LINE_DEPTH)),
    );

    const closed = lineValue((entry) => (entry.closed ? 1 : 0), line);
    return { home: mix(open, ellipse, closed), closed };
  };

  // WebGL2 runs this through transform feedback, so every read and write
  // stays on the particle's own index (REQ-ENG-05); the atlas is a read-only
  // texture, not a fourth buffer. The node is built with a count only: r187
  // throws when a dispatch size is passed for such a node.
  const update = Fn(() => {
    const position = positions.element(instanceIndex);
    const velocity = velocities.element(instanceIndex);
    const seed = seeds.element(instanceIndex);
    // Where the particle was before this step, which a carry steps from.
    const was = position.toVar();
    const wasMoving = velocity.toVar();
    const traits = traitsFor(seed);
    const star = starFor(traits);
    const skyLine = lineFor(traits);
    const forms = formsFor(traits, skyFoundFor(traits, star, skyLine));

    // The ambient home: the noise home, or for a flow particle its place on
    // its line once the release is complete.
    const onLine = traits.isFlow.mul(flowIn);
    const place = placeAt(traits, flowClock);
    const flow = flowHomeFor(seed, traits, place);
    const home = mix(
      homeFor(seed, frame, view.cameraDistance),
      flow.home,
      onLine,
    );

    // An open line that wrapped puts its particle back at the start, outside
    // the frame, in one step: the particle's own place before and after
    // tells it, so no other particle is read.
    const before = placeAt(traits, flowClock.sub(flowDelta));
    const wrapped = step(0.5, abs(place.sub(before)))
      .mul(float(1).sub(flow.closed))
      .mul(traits.isFlow)
      .mul(step(0.5, flowIn));

    // A particle's point in each shape comes from its own index, and its
    // seed scatters it between the points.
    const pointIn = (shape: Node<"float">) => shapeTexel(atlas, shape).xy;
    const jitter = fract(seed.xy.mul(vec2(97.13, 61.71)))
      .mul(2)
      .sub(1)
      .mul(SHAPE_JITTER);
    const shapePoint = mix(
      pointIn(shapeFrom).add(jitter).mul(shapeScaleFrom),
      pointIn(shapeTo).add(jitter).mul(shapeScaleTo),
      shapeMix,
    );
    const shape = vec3(
      shapePoint.add(shapeCentre),
      focusZ.add(seed.z.mul(SHAPE_DEPTH)),
    );
    // The egg's formation at the middle of the screen (eggs.ts eggPlacement).
    const texel = eggTexel();
    const egg = eggFor(seed, texel);
    const eggPoint = vec3(
      texel.xy.add(jitter).mul(eggScale),
      focusZ.add(seed.z.mul(SHAPE_DEPTH)),
    );

    const sheet = vec3(
      seed.xy.mul(frame).mul(SHEET_FIT),
      focusZ.add(seed.z.mul(SHEET_DEPTH)),
    );

    // The about strands: each particle has a fixed place across the frame,
    // and the waves travel through the strands. Their sizes are shares of
    // the half height (story.ts, strandPoint).
    const strand = traits.strand;
    const strandX = traits.along.mul(2).sub(1).mul(STRANDS_REACH).mul(frame.x);
    const strandWave = sin(
      strandX
        .div(frame.y)
        .mul(
          lookup(
            STRANDS.map((entry) => (2 * Math.PI) / entry.wavelength),
            strand,
          ),
        )
        .add(
          lookup(
            STRANDS.map((entry) => entry.phase),
            strand,
          ),
        )
        .sub(perStrand(strandPhase, strand)),
    );
    const strands = vec3(
      strandX,
      strandWave
        .mul(
          lookup(
            STRANDS.map((entry) => entry.amplitude),
            strand,
          ),
        )
        .mul(perStrand(strandLift, strand))
        .add(traits.across.mul(STRAND_THICKNESS))
        .add(STRANDS_CENTRE)
        .mul(frame.y),
      focusZ.add(seed.z.mul(LINE_DEPTH)),
    );

    // The contact sky (D-146): a star particle on its star, spread a little
    // more for a bright one; a line particle on its line.
    const spread = skyPixel.mul(
      star.z.min(2.5).mul(STAR_SPREAD_LIGHT_PX).add(STAR_SPREAD_PX),
    );
    const starPlace = star.xy.add(
      vec2(traits.spreadX, traits.spreadY).mul(spread),
    );
    // On the focus plane itself, with no depth: a star spread in depth
    // would smear sideways under the perspective, most at the screen's
    // edges, and read as a block of dots, not a point (D-146).
    const skyPlace = vec3(mix(skyLine.xy, starPlace, traits.isStar), focusZ);

    const formed = home
      .mul(forms.form.oneMinus())
      .add(shape.mul(forms.shape))
      .add(sheet.mul(forms.sheet))
      .add(strands.mul(forms.strands))
      .add(skyPlace.mul(forms.sky));

    // An area-even disc, so the dot is lit evenly and never burns.
    const dotAngle = seed.x.mul(Math.PI);
    const dotRadius = sqrt(seed.y.mul(0.5).add(0.5)).mul(
      pulse.mul(DOT_PULSE_RADIUS).add(1).mul(DOT_RADIUS).mul(dotSwell),
    );
    const dot = vec3(
      cos(dotAngle).mul(dotRadius).add(dotCentre.x),
      sin(dotAngle).mul(dotRadius).add(dotCentre.y),
      focusZ,
    );

    // A particle aims for its place in the field from the moment its release
    // begins, and only its light fades in. Aiming partway between the dot
    // and the home instead folds many particles onto one radius, a ring that
    // piles light to white.
    const released = releasedFor(seed, release, dotSeed, rankScale);
    const leaving = step(1e-4, released);
    // An egg takes its share of every particle, the dot's own too, and a
    // particle that has let go keeps only part of the story's pull, so
    // gravity can carry it (eggs.ts EggFrame). A falling piece keeps its
    // formation's point as its target while it lets go, so the fading pull
    // never drags its particles apart toward their places in the story.
    const target = mix(
      mix(dot, formed, leaving),
      eggPoint,
      egg.part.add(egg.kept).min(1),
    );
    const loosened = egg.free.mul(eggLoose);
    const recalled = egg.free.mul(eggRecall);

    const offset = target.sub(position);
    const recall = smoothstep(RECALL_NEAR, RECALL_FAR, offset.length());
    const ambientPull = mix(
      recall.mul(RECALL_PULL).add(HOME_PULL),
      float(FLOW_PULL),
      onLine,
    );
    const ambientDrag = mix(
      recall.mul(RECALL_DRAG).add(DRAG_PER_SECOND),
      float(FLOW_DRAG),
      onLine,
    );
    const storyPull = mix(
      float(DOT_PULL),
      mix(ambientPull, float(FORM_PULL), forms.form),
      leaving,
    )
      .mul(loosened.oneMinus())
      .mul(recalled.mul(EGG_RECALL_PULL).add(1));
    const storyDrag = mix(
      mix(
        float(DOT_DRAG),
        mix(ambientDrag, float(FORM_DRAG), forms.form),
        leaving,
      ),
      float(EGG_DRAG),
      loosened,
    ).mul(recalled.mul(EGG_RECALL_DRAG).add(1));
    // gg's fall: a particle that has fallen under the screen comes to rest
    // there while gravity holds (eggs.ts FALL_FLOOR), so the story calls it
    // back from just below the screen.
    const fallen = step(position.y, frame.y.mul(-FALL_FLOOR)).mul(
      eggGravity.div(FALL_GRAVITY).clamp(0, 1),
    );
    const pull = mix(storyPull, float(FORM_PULL), egg.part);
    const drag = mix(storyDrag, float(FORM_DRAG), egg.part).add(
      fallen.mul(egg.free).mul(FALL_REST_DRAG),
    );
    const lift = vec3(0, eggGravity.mul(egg.free).mul(fallen.oneMinus()), 0);

    // A falling piece keeps the formation's share of the noise, so it holds
    // together as it falls.
    const noiseShare = mix(
      mix(
        mix(float(1), float(FLOW_NOISE), onLine),
        float(FORM_NOISE),
        forms.form,
      ),
      float(FORM_NOISE),
      egg.part.add(egg.kept).min(1),
    );
    const drift = mx_noise_vec3(
      position
        .mul(NOISE_FREQUENCY)
        .add(vec3(0, 0, elapsedSeconds.mul(NOISE_SPEED))),
    )
      .mul(noiseShare.mul(noiseLevel).mul(released).mul(NOISE_FORCE))
      // The sky's stars and lines hold still; only its dust drifts (D-146).
      .mul(forms.sky.oneMinus());
    const away = position.sub(pointer);
    // Falls off with the cube of the distance, so the cursor stirs the
    // particles near it and leaves the rest of the field alone.
    const reach = away.dot(away).add(POINTER_SOFTENING);
    // The sky does not run from the pointer, which turns the head and draws
    // a constellation's lines there instead (D-146).
    const push = away.mul(
      pointerStrength.mul(skyWeight.oneMinus()).div(reach.mul(reach)),
    );

    velocity.addAssign(
      drift.add(offset.mul(pull)).add(push).add(lift).mul(stepSeconds),
    );
    velocity.mulAssign(stepSeconds.mul(drag).oneMinus());
    position.addAssign(velocity.mul(stepSeconds));

    const snap = max(reseat, wrapped);
    velocity.mulAssign(snap.oneMinus());
    position.assign(mix(position, target, snap));

    // A carry (carry-nodes.ts) takes the particle from where it was, in
    // place of the story's step, and keeps a reseat; a gather from beyond
    // the edges puts it there on its first step. Both tests read uniforms
    // only, so a field with no carry pays nothing more.
    If(carry.on.greaterThan(0.5), () => {
      const next = carry.step({
        place: mix(was, target, reseat),
        speed: wasMoving.mul(reseat.oneMinus()),
        seed,
        target,
        inDot: leaving.oneMinus(),
        seconds: stepSeconds,
      });
      velocity.assign(next.velocity);
      position.assign(next.place);
    });
    If(carry.seat.greaterThan(0.5), () => {
      position.assign(carry.edge(seed, target));
      velocity.assign(vec3(0, 0, 0));
    });
  })().compute(count);

  return {
    count,
    positions,
    velocities,
    seeds,
    stepSeconds,
    elapsedSeconds,
    frame,
    orbit,
    lineClear,
    pointer,
    pointerStrength,
    reseat,
    release,
    shapeFrom,
    shapeTo,
    shapeMix,
    shapeScaleFrom,
    shapeScaleTo,
    shapeWeight,
    shapeLoose,
    sheetWeight,
    strandsWeight,
    skyWeight,
    skyPixel,
    keep,
    noiseLevel,
    flowClock,
    flowDelta,
    focusZ,
    pulse,
    dotCentre,
    dotSwell,
    dotSeed,
    rankScale,
    shapeCentre,
    eggShown,
    eggRain,
    rippleSeconds,
    carry,
    update,

    /**
     * Points the field at a chapter's targets: the shapes and their morph,
     * the four formation weights, what the lines keep and the noise. The
     * release and the camera's push are not set here: the runtime follows
     * them over time and writes release itself.
     */
    applyTargets(
      targets: StoryTargets,
      shapeIndex: Record<ShapeId, number>,
    ): void {
      shapeFrom.value = shapeIndex[targets.shapeFrom];
      shapeTo.value = shapeIndex[targets.shapeTo];
      shapeMix.value = targets.shapeMix;
      shapeWeight.value = targets.shape;
      sheetWeight.value = targets.sheet;
      strandsWeight.value = targets.strands;
      skyWeight.value = targets.sky;
      keep.value = targets.keep;
      noiseLevel.value = targets.noise;
    },

    /**
     * Moves the flow clock by one step. It runs only once the release is
     * complete (story.ts, flowClockStep), so call it with the release the
     * step simulates, before the step's compute.
     */
    advanceFlow(seconds: number, releaseNow: number): void {
      const next = flowClockStep(flowClock.value, seconds, releaseNow);
      flowClock.value = next.clock;
      flowDelta.value = next.delta;
    },

    /** Puts the flow clock back to its start, so a still is the same each time. */
    resetFlow(): void {
      flowClock.value = 0;
      flowDelta.value = 0;
    },

    /**
     * An easter egg's moment (eggs.ts eggFrame), the atlas band of the shape
     * it forms, that shape's scale and its half height in sample space, by
     * which it lets go from the bottom up (0 for none, as the flip forms
     * none), and the size of the pieces it breaks into (eggs.ts EGG_CHUNK,
     * 0 for none); the rest values end it.
     */
    applyEgg(
      frame: EggFrame,
      shape: number,
      scale: number,
      halfHeight = 0,
      chunk = 0,
    ): void {
      eggOrder.value = halfHeight > 0 ? LET_GO_ORDER : 0;
      eggRank.value = halfHeight > 0 ? 0.5 / halfHeight : 0;
      eggChunk.value = chunk > 0 ? chunk : 0;
      eggForm.value = frame.form;
      eggFree.value = frame.free;
      eggGravity.value = frame.gravity;
      eggLoose.value = frame.loose;
      eggTrail.value = frame.trail;
      eggKeep.value = frame.keep;
      eggRecall.value = frame.recall;
      eggShown.value = frame.shown;
      eggRain.value = frame.rain;
      eggShape.value = shape;
      eggScale.value = scale;
    },

    /**
     * The flip's rain on one particle (eggs.ts rainAt), from its seed and its
     * place in the story, read in the vertex stage: x, how far above that
     * place it is drawn, in world units; y, the share of the rain's light it
     * takes. Both 0 while no rain falls, when it costs one test of a uniform.
     * Its place on the screen is its height and its place across, each over
     * the half height at its depth, so the rain's highest points and its
     * columns are the screen's whatever the depth.
     */
    rainFor(seed: Node<"vec3">, position: Node<"vec3">) {
      return Fn(() => {
        const out = vec2(0, 0).toVar();
        If(eggRain.greaterThan(0), () => {
          const unit = frame.y.mul(
            float(view.cameraDistance)
              .add(focusZ)
              .sub(position.z)
              .div(view.cameraDistance),
          );
          const across = position.x.div(unit);
          const y = position.y.div(unit);
          // The column's numbers, each mixed with the particle's own.
          const column = floor(across.mul(RAIN_COLUMNS));
          const own = (
            hash: number,
            mixes: readonly [number, number, number],
            share: number,
          ) =>
            mix(
              fract(sin(column.mul(hash)).mul(RAIN_HASH_SCALE)),
              traitOf(mixes, seed),
              share,
            );
          const start = own(RAIN_HASHES[0], TRAITS.egg, RAIN_SCATTER).mul(
            RAIN_START_SPREAD,
          );
          const pick = own(RAIN_HASHES[1], TRAITS.rise, RAIN_APEX_OWN)
            .mul(RAIN_HIGH - RAIN_LOW)
            .add(RAIN_LOW);
          const height = pick.sub(y).max(0);
          const riseSeconds = own(RAIN_HASHES[2], TRAITS.pace, RAIN_PACE_OWN)
            .mul(RAIN_RISE_MAX - RAIN_RISE_MIN)
            .add(RAIN_RISE_MIN);
          const since = eggRain.sub(start);
          const rising = since.div(riseSeconds).clamp(0, 1);
          const left = rising.oneMinus();
          const risen = left.mul(left).oneMinus();
          const falling = since
            .sub(riseSeconds)
            .sub(RAIN_HANG)
            .div(RAIN_FALL)
            .clamp(0, 1);
          const settled = smoothstep(0, 1, falling);
          const lit = smoothstep(0, RAIN_LIT_IN, rising)
            .mul(smoothstep(RAIN_LIT_OUT, 1, falling).oneMinus())
            .mul(smoothstep(0, RAIN_STILL, height));
          out.assign(
            vec2(height.mul(risen).mul(settled.oneMinus()).mul(unit), lit),
          );
        });
        return out;
      })();
    },

    /**
     * The ripple on one particle (ripple.ts rippleAt), from the place it is
     * drawn at, read in the vertex stage: x and y, how far outward from the
     * middle of the screen it is drawn, in world units; z, the share of its
     * own light it gains. All 0 while no ripple plays, when it costs one
     * test of a uniform. Its distance is its place on the screen over the
     * frame's half diagonal at its depth, so the ring is round on the screen
     * whatever the depth. Nothing but the particle's own place and the
     * clock is read, so it is the same on both backends (REQ-ENG-05).
     */
    rippleFor(position: Node<"vec3">) {
      return Fn(() => {
        const out = vec3(0, 0, 0).toVar();
        If(rippleSeconds.greaterThan(0), () => {
          const depth = float(view.cameraDistance)
            .add(focusZ)
            .sub(position.z)
            .div(view.cameraDistance);
          const across = position.xy.div(depth);
          const reach = across.length();
          const distance = reach.div(frame.length());
          const front = rippleSeconds
            .div(RIPPLE_SECONDS)
            .clamp(0, 1)
            .mul(RIPPLE_REACH + 2 * RIPPLE_WIDTH)
            .sub(RIPPLE_WIDTH);
          const crest = smoothstep(
            0,
            RIPPLE_WIDTH,
            abs(distance.sub(front)),
          ).oneMinus();
          const strength = smoothstep(
            RIPPLE_FADE_FROM,
            RIPPLE_REACH,
            distance,
          ).oneMinus();
          const wave = crest.mul(strength);
          // The middle itself has no way out, and the ring is at rest there.
          const outward = across.div(reach.max(1e-4));
          out.assign(
            vec3(
              outward.mul(wave.mul(RIPPLE_PUSH).mul(frame.y).mul(depth)),
              wave.mul(RIPPLE_LIFT),
            ),
          );
        });
        return out;
      })();
    },

    /** Each about strand's amplitude multiple and wave phase (eggs.ts). */
    setStrands(lifts: Readonly<Levels>, phases: Readonly<Levels>): void {
      strandLift.value.set(lifts[0], lifts[1], lifts[2]);
      strandPhase.value.set(phases[0], phases[1], phases[2]);
    },

    /**
     * Per particle values for the material, read from the particle's seed and
     * its own index (use them in the vertex stage, as the rim is used today).
     * rim: 0 to 1, how near the particle sits to its formation's outline.
     * layer: 0 to 1, how far forward its layer sits, 1 for the front layer,
     * the logo, the wordmark, the sheet, the bright strand, the sky and every
     * particle not in a formation. line: 0 to 1, the light of the flow line
     * the particle is streaming on, times flowIn and the share not in a
     * formation; 0 for the backdrop. form: how much of a formation the
     * particle takes, 0 to 1, lit by the formation's light: an easter egg's
     * included, and its trail (eggs.ts EggFrame). carry: the share that is the
     * story's shape, the one formation placed at the stage (shapeCentre),
     * which the stage follow's trail carries; the sheet, the strands and the
     * sky sit on the screen and stay where they are. isFlow: 1 for a flow
     * particle, 0 for the backdrop. flowIn: how far the lines have taken over
     * from the noise homes, 0 until the bloom's release nears its end. gain:
     * what the particle's light is multiplied by, 1 outside the sky; in the
     * contact sky a star's light by its magnitude, a line's shown light, and
     * the faint dust between (story.ts, SKY_DIM). steady: 0 to 1, how much of
     * an egg's falling piece the particle is, which keeps its light at any
     * speed (EggFrame keep).
     */
    look(seed: Node<"vec3">) {
      const traits = traitsFor(seed);
      const star = starFor(traits);
      const skyLine = lineFor(traits);
      const forms = formsFor(traits, skyFoundFor(traits, star, skyLine));
      const texel = eggTexel();
      const egg = eggFor(seed, texel);
      const texelFrom = shapeTexel(atlas, shapeFrom);
      const texelTo = shapeTexel(atlas, shapeTo);
      const shapeRim = mix(texelFrom.z, texelTo.z, shapeMix);
      const shapeLayer = mix(texelFrom.w, texelTo.w, shapeMix);
      const sheetRim = smoothstep(
        1 - SHEET_RIM,
        1,
        max(abs(seed.x), abs(seed.y)),
      );
      const strandLight = lookup(
        STRANDS.map((entry) => entry.light),
        traits.strand,
      );
      const storyRim = shapeRim
        .mul(forms.shape)
        .add(sheetRim.mul(forms.sheet))
        .min(1);
      const storyLayer = shapeLayer
        .mul(forms.shape)
        .add(forms.sheet)
        .add(strandLight.mul(forms.strands))
        .add(forms.sky)
        .add(forms.form.oneMinus());
      // An egg's formation is one front layer with its own rim. A particle
      // that has let go keeps the trail's share of its light (eggs.ts
      // litShare), so it is seen falling or flying back, and gg's falling
      // pieces keep their outline too (EggFrame keep).
      const lit = egg.part.add(egg.free.mul(eggTrail)).min(1);
      const rim = mix(storyRim, texel.z, egg.part.add(egg.kept).min(1));
      const layer = mix(storyLayer, float(1), lit);
      const form = mix(forms.form, float(1), lit);
      const line = traits.isFlow
        .mul(flowIn)
        .mul(form.oneMinus())
        .mul(lineValue((entry) => entry.light, traits.line));
      // In the sky a star's light by its magnitude and boost, a line's shown
      // light; outside it the dust dims while the sky holds.
      const skyGain = mix(skyLine.z, sqrt(star.z).mul(star.w), traits.isStar);
      const outside = float(1).sub(skyWeight.mul(SKY_DIM));
      // With the particle's own sky form, so the sky's light grows with
      // its weight from its first frame instead of jumping (D-146).
      const gain = mix(mix(outside, skyGain, forms.sky), float(1), lit);
      return {
        rim,
        layer,
        line,
        form,
        carry: forms.shape.mul(lit.oneMinus()),
        isFlow: traits.isFlow,
        flowIn,
        gain,
        steady: egg.kept,
      };
    },
  };
}

export type Simulation = ReturnType<typeof createSimulation>;
