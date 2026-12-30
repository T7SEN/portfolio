import {
  DataTexture,
  FloatType,
  NearestFilter,
  RGBAFormat,
  Timer,
  WebGPURenderer,
} from "three/webgpu";

import { colors } from "@/tokens/colors";

import { EGG_SECONDS, LIVE_PASSES } from "../story";
import { adapterPowerPreference } from "../tier/environment";
import { median } from "../tier/probe";
import type {
  CarryMove,
  ChapterId,
  EggId,
  FieldLook,
  PassCard,
  Runtime,
  RuntimeFactory,
  RuntimeOptions,
  SkyView,
  Stage,
  Stages,
} from "../types";
import type * as Catalogue from "../sky/catalogue";
import { skyFrame, type SkyCatalogue } from "../sky/sky";
import {
  ADAPT_EVERY_MS,
  FRAME_WINDOW,
  RECENT_FRAMES,
  nextResolution,
  startResolution,
} from "./adaptive";
import { packAtlas, type Atlas } from "./atlas";
import { liveBackend } from "./backend";
import {
  CARRY_DARK,
  CARRY_NONE,
  CARRY_REST,
  PICTURE_STEP_PX,
  SCATTER_FAR,
  TITLE_STEP_PX,
  areaShare,
  carryCentre,
  carryFrom,
  carryLength,
  carryLights,
  carryMoment,
  cleanCarry,
  packTargets,
  type CarryFrom,
  type CarryMoment,
  type CarryType,
  fitPicture,
} from "./carry";
import { sampleTitle } from "./carry-title";
import {
  EGG_CHUNK,
  EGG_REST,
  EGG_SHAPE,
  SILENT,
  cleanLevels,
  easeLevels,
  eggFrame,
  eggLight,
  eggPlacement,
  formedShare,
  isEgg,
  litShare,
  stepPhases,
  strandLifts,
  type Levels,
} from "./eggs";
import { createField, viewFor } from "./field";
import { createHalftone, halftoneWorks } from "./halftone";
import {
  CELL_PX,
  FIELD_MARGIN,
  cellFor,
  gridFor,
  halftoneLight,
  haloReach,
  heroLight,
  liveLook,
  sprinkle,
  stageToCss,
  worldToCss,
} from "./halftone-rules";
import { copyCards, layoutCards, sameCards, tierOf } from "./pass-rules";
import { createPasses } from "./passes";
import { RIPPLE_SECONDS } from "./ripple";
import { createSkyField } from "./sky-field";
import { FORM_DRAG, FORM_PULL, createSimulation } from "./simulation";
import {
  AMBIENT,
  FLOW_SHARE,
  MARK_BACK_SECONDS,
  MARK_LET_GO_AWAY_SECONDS,
  MARK_LET_GO_SECONDS,
  MARK_REACH,
  calmKey,
  calmProgress,
  chapterTargets,
  dotSwell,
  fitScale,
  follow,
  formationStage,
  formedArea,
  formedLight,
  formsMark,
  glideStage,
  lettingGo,
  openLineClear,
  orbitAxes,
  releaseRankScale,
  stagedFrame,
  stagedTargets,
  swirlShows,
  type StoryTargets,
} from "./story";

// A long pause (a hidden tab, a slow first frame) must not fling the field.
const MAX_STEP_SECONDS = 1 / 30;
// A still frame shows a field that has found its flow, not the even haze it
// starts as, or a formation that has gathered. Each step is MAX_STEP_SECONDS
// long, so this is three seconds.
const SETTLE_STEPS = 90;
// Homes reach a tenth past the frame (simulation.ts), so a still frame fits
// until the frame's shape has changed by more than that.
const RESEAT_BEYOND = 0.1;

// How far the camera pushes into the field across the work chapter, in
// world units (the camera stands 5 from the focus plane).
const PUSH_DEPTH = 1.6;
// The values the particles cannot smooth by their own inertia follow the
// story over these times: the release decides what is seen, the push moves
// the camera and the light changes every sprite at once. A jump to another
// chapter then glides instead of flashing.
const RELEASE_FOLLOW_SECONDS = 0.45;
const PUSH_FOLLOW_SECONDS = 0.6;
const LIGHT_FOLLOW_SECONDS = 0.5;
// The hero's dot breathes once in this time.
const PULSE_SECONDS = 2.8;
// The swirl at the pointer winds up and lets go over this time, and the
// lattice inside a work frame fades in and out over this one.
const SWIRL_FOLLOW_SECONDS = 0.3;
const FRAME_FOLLOW_SECONDS = 0.4;

// The stage follow (types.ts, setStage). A stage that moves by at most
// STAGE_STEP between two calls, in normalised device coordinates, is taken
// at once: the work stage arrives on every scroll frame while its row moves
// up the screen, and a shape must stay inside its frame. A longer move is a
// jump, a new row or a new layout, and glides (REQ-SCR-05). A fast wheel or
// a fling moves a frame well under a tenth of the screen between two
// frames; a new row moves its stage by most of the screen.
const STAGE_STEP = 0.2;

// The followed centres, in pairs, for the moves taken at once.
type CentrePair = readonly ["dotX", "dotY"] | readonly ["shapeX", "shapeY"];
const DOT_PAIR: ReadonlyArray<CentrePair> = [["dotX", "dotY"]];
const CENTRE_PAIRS: ReadonlyArray<CentrePair> = [
  ["dotX", "dotY"],
  ["shapeX", "shapeY"],
];
// The making-of's stage is the pass viewer's frame. It moves with the page on
// every scroll frame, and a long move, a fast flick or a new layout, is taken
// at once too, so the mark never leaves its strips.
// The particles still fly to a stage taken at once with their own inertia,
// so they would trail a moving frame by about half a second of its motion.
// The runtime follows the formed particles' own centre with the spring a
// formed particle feels (simulation.ts FORM_PULL and FORM_DRAG), stepped
// the way the compute node steps a particle, and draws the formed
// particles ahead by the gap between it and the stage: the
// trail. Every formed particle feels the same linear spring toward its own
// point round the centre, so they all lag by the same amount, and the
// formation is drawn on its stage with no lag while its particles catch up
// unseen. Only the drawn place moves; the simulation is untouched, and
// every value stays the particle's own (REQ-ENG-05).

interface Loss {
  message: string | null;
  report: (() => void) | null;
}

interface Story {
  chapter: ChapterId;
  progress: number;
}

function sameTargets(a: StoryTargets, b: StoryTargets): boolean {
  return (Object.keys(a) as Array<keyof StoryTargets>).every(
    (key) => a[key] === b[key],
  );
}

// Float RGBA, read only with textureLoad: nearest filtering and no mipmaps,
// so WebGPU binds it without a sampler, as unfilterable-float, or as float
// where the device has float32-filterable (three r187, WebGPUBindingUtils),
// and WebGL2 reads it with texelFetch inside the transform feedback pass.
function atlasTexture(atlas: Atlas): DataTexture {
  const texture = new DataTexture(
    atlas.data,
    atlas.width,
    atlas.height,
    RGBAFormat,
    FloatType,
  );
  texture.minFilter = NearestFilter;
  texture.magFilter = NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

/** A stage's numbers with anything not finite replaced, kept as sent. */
function finiteStage(stage: Stage): Stage {
  const finite = (value: number) => (Number.isFinite(value) ? value : 0);
  return {
    x: finite(stage.x),
    y: finite(stage.y),
    halfWidth: Math.max(finite(stage.halfWidth), 0),
    halfHeight: Math.max(finite(stage.halfHeight), 0),
  };
}

/**
 * The contact sky's catalogue (D-146), or an empty one when its chunk fails
 * to load: the sky then has no stars, and the field still runs.
 */
export function loadSkyCatalogue(
  load: () => Promise<typeof Catalogue> = () => import("../sky/catalogue"),
): Promise<SkyCatalogue> {
  return load().then(
    (module) => ({
      stars: module.SKY_STARS,
      segments: module.SKY_SEGMENTS,
      constellations: module.SKY_CONSTELLATIONS,
    }),
    () => ({ stars: [], segments: [], constellations: [] }),
  );
}

function startRuntime(
  renderer: WebGPURenderer,
  options: RuntimeOptions,
  loss: Loss,
  look: FieldLook,
  catalogue: SkyCatalogue,
): Runtime {
  const { canvas } = options;
  const backend = liveBackend(renderer);
  const particleCount = Math.max(1, Math.floor(options.particleCount[backend]));

  const cssSize = () => ({
    width: Math.max(1, canvas.clientWidth),
    height: Math.max(1, canvas.clientHeight),
  });

  const firstSize = cssSize();
  let view = viewFor(firstSize.width / firstSize.height);
  const atlas = packAtlas();
  const shapes = atlasTexture(atlas);
  // The contact sky's stars, moved to this year once (D-146).
  const skyField = createSkyField(catalogue, Date.now());
  const simulation = createSimulation(particleCount, view, shapes, skyField);
  // The field chapter's ellipse round the wordmark, and the open lines clear
  // of it, for this frame.
  const placeOrbit = () => {
    const { a, b } = orbitAxes(view, atlas.extents.wordmark);
    simulation.orbit.value.set(a, b);
    simulation.lineClear.value = openLineClear(view, atlas.extents.wordmark);
  };
  placeOrbit();
  // The making-of's passes are the halftone's own, so the soft look has
  // none; the velocity draw is built only for a tier that shows it live.
  const tier = tierOf(backend);
  const field = createField(
    simulation,
    look,
    LIVE_PASSES[tier].includes("velocity"),
  );
  const halftone = look === "halftone" ? createHalftone(particleCount) : null;
  const passes =
    halftone === null ? null : createPasses(halftone, field.velocity);
  renderer.setClearColor(colors.void, 1);

  // The step comes from three's Timer, not the TSL deltaTime node, which
  // would hand the whole length of a pause to the first frame after it.
  const timer = new Timer();
  timer.connect(canvas.ownerDocument);

  let running = false;
  let disposal: Promise<void> | null = null;
  let passesWarmed = false;
  let frames = 0;
  let steps = 0;
  let elapsedSeconds = 0;
  let previousFrameTime: number | null = null;
  // True while the frame on screen is a settled still and not a paused loop.
  let still = false;
  // The aspect the particles were last seated for.
  let seatedAspect = firstSize.width / firstSize.height;

  // The latest story the page sent, and the targets the field is pulled to.
  // Null story: the ambient field, as before any chapter is known.
  let story: Story | null = null;
  let targets: StoryTargets = AMBIENT;
  // The still frame's own name (story.ts, calmKey); null while it runs.
  let stillKey: string | null = null;
  // True from the first story the field hears until its next step, which
  // puts every particle straight on its target, so the page never shows the
  // ambient field gathering into, say, the hero's dot.
  let seatPending = false;
  const followed = {
    release: 1,
    push: 0,
    light: 1,
    white: 0,
    swirl: 0,
    frame: 0,
    dotX: 0,
    dotY: 0,
    dotSwell: 1,
    shapeX: 0,
    shapeY: 0,
  };
  let lightTarget = 1;
  let formTarget = 0;
  let whiteTarget = 0;
  // The formed particles' own centre and its speed, in world units (see
  // FORM_PULL).
  const trail = { x: 0, y: 0, speedX: 0, speedY: 0 };
  // Where the page puts the dot, the work chapter's shapes and the
  // making-of's mark (types.ts, Stage); none until the page has measured
  // its layout.
  let stages: Stages = {};
  // The making-of's mark letting go of its particles (story.ts, markKept):
  // loose runs from 0 to 1, or back to 0 when its frame returns meanwhile;
  // null while it stands or there is none. markStage is the last frame the
  // page sent for it, which it rides until its last particle has left.
  let letGo: { loose: number; back: boolean } | null = null;
  let markStage: Stage | undefined;
  // The dot's centre and how many times its size it is drawn (story.ts,
  // glideStage and dotSwell), and the formation's centre.
  const centre = { dotX: 0, dotY: 0, dotSwell: 1, shapeX: 0, shapeY: 0 };
  // The making-of's live strips as the page last sent them (types.ts,
  // PassCard); null while none are on screen, and then no pass is drawn.
  let cards: PassCard[] | null = null;
  // The page's view of the contact sky (types.ts, SkyView); null until it
  // sends one, and then the sky is the moment, unturned, with no lines.
  let skyView: SkyView | null = null;
  // The easter egg that plays (eggs.ts) and how long it has, in the field's
  // own time; null while none does. held is the share of the field that
  // keeps its formation's white, lit the share lit with its light, and light
  // that light (eggs.ts formedShare, litShare and eggLight): the field's
  // white leans to the formation's by held and its light to the egg's by lit.
  let egg: { id: EggId; seconds: number } | null = null;
  const eggLook = { held: 0, lit: 0, light: 1 };
  // How long the ripple has played, in the field's own time (ripple.ts);
  // null while none does.
  let rippleClock: number | null = null;
  // The carry that has the particles (carry.ts), its clock in the field's
  // own time and what it started from; null while none does. first and seat
  // are owed to its next step: the start speed and kick, the seat beyond the
  // edges. centred: its centre has been taken, on its first step, once the
  // page has sent the story it moves with. now: its moment as last stepped,
  // which the halftone's dot, lattice and white follow.
  let carrying: {
    type: CarryType;
    clock: number;
    from: CarryFrom;
    first: boolean;
    seat: boolean;
    centred: boolean;
  } | null = null;
  let carryNow: CarryMoment = CARRY_NONE;
  // The sound's levels as last sent, as eased toward on each step, and each
  // about strand's wave phase (eggs.ts); silence until the page sends any.
  let audioTarget: Levels = [...SILENT];
  let audio: Levels = [...SILENT];
  let phases: Levels = [...SILENT];
  // The last pointer the page sent. It pushes the particles only while the
  // field runs: the page lets go of the pointer only after calm has frozen
  // the field, and a settle with the push on would press a hole at the
  // cursor into the still (REQ-A11Y-03).
  const pointer = { x: 0, y: 0, active: false };

  let resolution = startResolution(window.devicePixelRatio);
  let bufferWidth = 0;
  let bufferHeight = 0;
  let bufferRatio = 0;
  const frameTimes: number[] = [];
  let sinceAdaptMs = 0;
  // True while the canvas has no CSS size.
  let unseen = false;

  // Shapes are sized for the stage they form in, inside the frame, so a new
  // frame, a new stage or new targets size them again and move the centres
  // they are pulled to.
  const refit = () => {
    const aspect = view.halfWidth / view.halfHeight;
    const dot = stagedFrame(
      glideStage(stages.hero, targets.travel, aspect),
      view,
    );
    const isMark = letGo !== null || story?.chapter === "making-of";
    const shapes = stagedFrame(
      letGo !== null
        ? markStage
        : formationStage(story?.chapter ?? null, stages, aspect),
      view,
      isMark ? MARK_REACH : 1,
    );
    centre.dotX = dot.centreX;
    centre.dotY = dot.centreY;
    centre.dotSwell = dotSwell(targets.travel);
    centre.shapeX = shapes.centreX;
    centre.shapeY = shapes.centreY;
    simulation.shapeScaleFrom.value = fitScale(
      atlas.extents[targets.shapeFrom],
      shapes.frame,
    );
    simulation.shapeScaleTo.value = fitScale(
      atlas.extents[targets.shapeTo],
      shapes.frame,
    );
    formTarget = Math.min(
      targets.shape + targets.sheet + targets.strands + targets.sky,
      1,
    );
    // Only a shape, the sheet or the sky turns its densest cells white: the
    // sky's brightest stars. The preview draws the about strands in violet
    // and glow alone, and on a phone the strands' crossings reached white
    // under the about text, 3.18 to 1 for muted text through its plate
    // (REQ-A11Y-06).
    whiteTarget = Math.min(targets.shape + targets.sheet + targets.sky, 1);
    // The halftone's fill lands on the glow token whatever the area the
    // formation packs into; the soft look keeps its own rule.
    lightTarget =
      look === "halftone"
        ? halftoneLight(
            formedArea(targets, atlas.extents, view, shapes.frame),
            formTarget,
          )
        : formedLight(targets, atlas.extents, view, shapes.frame);
  };

  // The halftone pass places the hero dot and the work frame's lattice in
  // CSS pixels: the dot where the simulation's dot is, the lattice exactly
  // on the frame the page measured, with no follow, so it moves with it.
  const showLook = () => {
    if (halftone === null) return;
    const dot = worldToCss(
      followed.dotX,
      followed.dotY,
      view.halfWidth,
      view.halfHeight,
      bufferWidth,
      bufferHeight,
    );
    // A carry hands the dot's light to the particles leaving it and takes
    // it back as they gather, dims the frame's lattice with the field, takes
    // a formed shape's white away with it, and turns a re-formed title's
    // densest cells white (carry.ts carryMoment).
    halftone.setHero({
      x: dot.x,
      y: dot.y,
      reach: haloReach(stages.hero, bufferWidth, bufferHeight),
      light: heroLight(followed.release) * carryNow.hero,
      pulse: simulation.pulse.value,
      swell: followed.dotSwell,
    });
    const frame =
      stages.work === undefined
        ? { x: 0, y: 0, halfWidth: 0, halfHeight: 0 }
        : stageToCss(finiteStage(stages.work), bufferWidth, bufferHeight);
    halftone.setFrame({ ...frame, light: followed.frame * carryNow.frame });
    halftone.setFormed(
      Math.max(
        (followed.white + (1 - followed.white) * eggLook.held) * carryNow.frame,
        carryNow.white,
      ),
    );
  };

  const showFollowed = () => {
    simulation.release.value = followed.release;
    field.light.value =
      followed.light + (eggLook.light - followed.light) * eggLook.lit;
    field.setFocus(-followed.push * PUSH_DEPTH);
    simulation.dotCentre.value.set(followed.dotX, followed.dotY);
    simulation.dotSwell.value = followed.dotSwell;
    simulation.shapeCentre.value.set(followed.shapeX, followed.shapeY);
    // The dot in the seeds' square, where homes span -1 to 1 at the frame
    // and FIELD_MARGIN past it, for the order of the bloom.
    const seedX = followed.dotX / (view.halfWidth * FIELD_MARGIN);
    const seedY = followed.dotY / (view.halfHeight * FIELD_MARGIN);
    simulation.dotSeed.value.set(seedX, seedY);
    simulation.rankScale.value = releaseRankScale(seedX, seedY);
    field.setDrawOffset(followed.shapeX - trail.x, followed.shapeY - trail.y);
    // A carried field turns about no pointer: the page under it has gone.
    field.setSwirl(carrying === null ? followed.swirl : 0);
    showLook();
  };

  /**
   * Puts the formed particles' modelled centre on the stage, at rest, so a
   * seated mark is drawn where it forms.
   */
  const seatTrail = () => {
    trail.x = followed.shapeX;
    trail.y = followed.shapeY;
    trail.speedX = 0;
    trail.speedY = 0;
  };

  /** One step of the trail, as the compute node steps a formed particle. */
  const stepTrail = (seconds: number) => {
    trail.speedX += (followed.shapeX - trail.x) * FORM_PULL * seconds;
    trail.speedY += (followed.shapeY - trail.y) * FORM_PULL * seconds;
    trail.speedX *= 1 - seconds * FORM_DRAG;
    trail.speedY *= 1 - seconds * FORM_DRAG;
    trail.x += trail.speedX * seconds;
    trail.y += trail.speedY * seconds;
  };

  /** Puts the followed centres on their targets at once. */
  const jumpCentres = () => {
    followed.dotX = centre.dotX;
    followed.dotY = centre.dotY;
    followed.dotSwell = centre.dotSwell;
    followed.shapeX = centre.shapeX;
    followed.shapeY = centre.shapeY;
    seatTrail();
  };

  /**
   * A stage that moved a little since the last one is taken at once (see
   * STAGE_STEP): the followed centre moves by the same amount, so a glide
   * still under way keeps its course and the move is not slowed by it. The
   * dot's swell goes with its place. The making-of's mark takes every move
   * of its stage at once, however long, while it lets go too.
   */
  const takeSmallMoves = (
    before: typeof centre,
    pairs: ReadonlyArray<CentrePair> = CENTRE_PAIRS,
  ) => {
    for (const [x, y] of pairs) {
      const moveX = centre[x] - before[x];
      const moveY = centre[y] - before[y];
      const moved = Math.hypot(moveX / view.halfWidth, moveY / view.halfHeight);
      if (x === "dotX" && moved <= STAGE_STEP) {
        followed.dotSwell += centre.dotSwell - before.dotSwell;
      }
      if (!(moved > 0)) continue;
      const isMark =
        x === "shapeX" && (letGo !== null || story?.chapter === "making-of");
      if (moved <= STAGE_STEP || isMark) {
        followed[x] += moveX;
        followed[y] += moveY;
      }
    }
  };

  /** The mark has let go of its last particle, or stands again. */
  const endLetGo = () => {
    letGo = null;
    simulation.shapeLoose.value = 0;
  };

  /** Points the field at new targets; `now` skips the follow. */
  const aim = (next: StoryTargets, now: boolean) => {
    // Put straight on its targets, a field has nothing left to let go of.
    if (now) endLetGo();
    targets = next;
    simulation.applyTargets(next, atlas.index);
    refit();
    if (now) {
      followed.release = next.release;
      followed.push = next.push;
      followed.light = lightTarget;
      followed.white = whiteTarget;
      jumpCentres();
      showFollowed();
    }
  };

  // The swirl shows only while the pointer stirs a running field in the
  // field chapter (story.ts, swirlShows); a still has none (REQ-A11Y-03).
  const applyPointer = () => {
    field.setPointer(pointer.x, pointer.y, pointer.active && !still);
    if (still) {
      followed.swirl = 0;
      field.setSwirl(0);
    }
  };

  // Both on the stages the page has sent: the making-of forms its mark only
  // while the pass viewer's frame is sent (story.ts, stagedTargets).
  const liveTargets = () => {
    if (story === null) return AMBIENT;
    const next = stagedTargets(
      story.chapter,
      chapterTargets(story.chapter, story.progress),
      stages,
    );
    return letGo === null ? next : lettingGo(next);
  };

  const hasMark = () => formsMark(story?.chapter ?? null, stages);

  /**
   * The mark was there before this command and is not now, or the other way
   * round. A running field lets go of it over a moment, and takes it back
   * from there if its frame returns meanwhile. One that nobody sees move, and
   * one whose particles an easter egg or a carry has, drops it at once.
   */
  const turnMark = (had: boolean) => {
    const has = hasMark();
    if (has === had) return;
    if (has) {
      if (letGo !== null) letGo.back = true;
      return;
    }
    if (!running || seatPending || egg !== null || carrying !== null) {
      endLetGo();
      return;
    }
    letGo = { loose: letGo?.loose ?? 0, back: false };
  };

  /**
   * One step of the mark letting go. Its particles are the flow's by the end
   * of it, so the story's own targets take over with nothing to jump.
   */
  const stepLetGo = (seconds: number) => {
    if (letGo === null) return;
    const isAway = stages["making-of"] === undefined;
    letGo.loose += letGo.back
      ? -seconds / MARK_BACK_SECONDS
      : seconds / (isAway ? MARK_LET_GO_AWAY_SECONDS : MARK_LET_GO_SECONDS);
    if (letGo.loose > 0 && letGo.loose < 1) {
      simulation.shapeLoose.value = letGo.loose;
      // Its white goes with the particles, so none flares as it thins.
      whiteTarget = 1 - letGo.loose;
      return;
    }
    const isGone = letGo.loose >= 1;
    endLetGo();
    aim(liveTargets(), false);
    if (!isGone) return;
    followed.shapeX = centre.shapeX;
    followed.shapeY = centre.shapeY;
    seatTrail();
  };

  const calmTargets = () =>
    story === null
      ? AMBIENT
      : stagedTargets(
          story.chapter,
          chapterTargets(
            story.chapter,
            calmProgress(story.chapter, story.progress),
          ),
          stages,
        );

  const currentCalmKey = () =>
    story === null ? "ambient" : calmKey(story.chapter, story.progress);

  // A still is one draw, so it takes the screen's sharpest ratio whatever
  // the running field's frames had led to: no frame follows it to raise it.
  const ownRatio = () =>
    still
      ? startResolution(window.devicePixelRatio).pixelRatio
      : resolution.pixelRatio;

  // Sizing the drawing buffer clears the canvas and makes WebGPU configure
  // its context again, even when nothing changed (three r187, CanvasTarget),
  // so unchanged values stop here. The canvas is sized by CSS; this call
  // never writes its style.
  const applySize = (): boolean => {
    // A canvas with no CSS size is hidden, not small: its wrapper is display
    // none on every route but the home page. It keeps its buffer and its
    // seat. Only the first sizing takes the clamped size, so a runtime built
    // on a hidden host still starts.
    unseen = canvas.clientWidth === 0 || canvas.clientHeight === 0;
    if (unseen && bufferWidth > 0) return false;

    const { width, height } = cssSize();
    // An unseen first buffer is one pixel at a ratio of 1: a ratio under 1
    // would floor it to no pixels at all. The frame loop puts the real ratio
    // back once the canvas is shown.
    const ratio = unseen ? 1 : ownRatio();
    if (
      width === bufferWidth &&
      height === bufferHeight &&
      ratio === bufferRatio
    ) {
      return false;
    }

    bufferWidth = width;
    bufferHeight = height;
    bufferRatio = ratio;
    renderer.setDrawingBufferSize(width, height, ratio);
    view = field.setAspect(width / height);
    placeOrbit();
    placeCarry(width, height);
    // The cell grid comes from the CSS size alone, so a new pixel ratio
    // draws each dot more or less finely and never moves the lattice.
    const grid = gridFor(width, height);
    field.setGrid(grid, width, height);
    halftone?.resize(grid, width, height, ratio);
    const lit = sprinkle(particleCount, width, height, FLOW_SHARE);
    field.setSprinkle(lit.share, lit.gain);
    refit();
    showFollowed();
    return true;
  };

  /** Ends the egg at once: the field is the story's again. */
  const endEgg = () => {
    egg = null;
    eggLook.held = 0;
    eggLook.lit = 0;
    simulation.applyEgg(EGG_REST, 0, 1);
  };

  /**
   * The carry's sizes for this frame: how far a scatter flies, in world
   * units at the focus plane (carry.ts SCATTER_FAR of the longer side), and
   * a CSS pixel there, smaller on a narrow screen for the burst, as its
   * cells are (halftone-rules.ts cellFor).
   */
  const placeCarry = (width: number, height: number) => {
    simulation.carry.far.value =
      SCATTER_FAR * 2 * Math.max(view.halfWidth, view.halfHeight);
    simulation.carry.pixel.value =
      ((2 * view.halfHeight) / height) * (cellFor(width) / CELL_PX);
  };

  /**
   * Ends the carry at once. The particles stay where it left them; the
   * caller seats them on the story where the field must be its own again.
   */
  const endCarry = () => {
    carrying = null;
    carryNow = CARRY_NONE;
    simulation.carry.rest();
  };

  /**
   * A re-form's targets for the screen as it is now: the title's letters
   * drawn with the page's font, the picture's dot grid, packed into the
   * targets' texture, with the light that brings each to its tone.
   */
  const placeTargets = (move: Extract<CarryMove, { type: "reform" }>) => {
    const { width, height } = cssSize();
    const title = sampleTitle(canvas.ownerDocument, move.title, width, height);
    const { points: picture, step: pictureStep } =
      move.picture === null
        ? { points: [], step: PICTURE_STEP_PX }
        : fitPicture(move.picture, width, height, title.length / 2);
    simulation.carry.setTargets(
      packTargets(title, picture, width, height, { pictureStep }),
      carryLights(
        areaShare(title.length / 2, TITLE_STEP_PX, width, height),
        areaShare(picture.length / 2, pictureStep, width, height),
      ),
    );
  };

  /**
   * One step of the carry's clock: its moment, and on its first step its
   * centre, the hero's dot while the dot shows and the middle of the screen
   * otherwise, from the story the page has sent by then. A scatter or a
   * re-form at its length is held; a gather at its length ends, and the
   * story has the field again. The clock takes the frame's whole length,
   * past the particles' own longest step, since the page times its side by
   * the wall clock: on a slow device the light still reaches its end before
   * the page puts the field away. Only the first step is capped, because
   * that frame may have begun long before the move did.
   */
  const stepCarry = (seconds: number) => {
    if (carrying === null) return;
    const nodes = simulation.carry;
    if (!carrying.centred) {
      carrying.centred = true;
      const gathering = carrying.type === "gather";
      const point = carryCentre(
        gathering
          ? { x: centre.dotX, y: centre.dotY }
          : { x: followed.dotX, y: followed.dotY },
        heroLight(gathering ? targets.release : followed.release),
      );
      nodes.centre.value.set(point.x, point.y);
    }
    carrying.clock += carrying.first
      ? Math.min(seconds, MAX_STEP_SECONDS)
      : seconds;
    const length = carryLength(carrying.type);
    carryNow = carryMoment(carrying.type, carrying.clock, carrying.from);
    if (carryNow.done && carrying.type === "gather") {
      endCarry();
      return;
    }
    nodes.apply(carryNow, Math.min(carrying.clock, length), length);
    nodes.first.value = carrying.first ? 1 : 0;
    nodes.seat.value = carrying.seat ? 1 : 0;
    carrying.first = false;
    carrying.seat = false;
  };

  /** Ends the ripple at once: every particle is drawn where it is. */
  const endRipple = () => {
    rippleClock = null;
    simulation.rippleSeconds.value = 0;
  };

  /**
   * One step of the ripple's clock, which each particle reads where it is
   * drawn (simulation.ts rippleFor). It ends on 0, where nothing is moved.
   */
  const stepRipple = (seconds: number) => {
    if (rippleClock === null) return;
    rippleClock += seconds;
    if (rippleClock >= RIPPLE_SECONDS) {
      endRipple();
      return;
    }
    simulation.rippleSeconds.value = rippleClock;
  };

  /**
   * One step of the egg's clock: its moment, its shape's band and scale for
   * the frame as it is now, and the share and light of its formation. It
   * ends on the rest values, which the story already holds.
   */
  const stepEgg = (seconds: number) => {
    if (egg === null) return;
    egg.seconds += seconds;
    if (egg.seconds >= EGG_SECONDS[egg.id]) {
      endEgg();
      return;
    }
    const moment = eggFrame(egg.id, egg.seconds);
    const shape = EGG_SHAPE[egg.id];
    // The flip forms no shape and lights no share of the field: its rain
    // carries a light of its own (field.ts), so the story's stays.
    const extent = shape === null ? null : atlas.extents[shape];
    const placed = extent === null ? null : eggPlacement(extent, view);
    eggLook.held = formedShare(moment);
    eggLook.lit = litShare(moment);
    eggLook.light =
      placed === null ? followed.light : eggLight(placed.area, look);
    simulation.applyEgg(
      moment,
      shape === null ? 0 : atlas.index[shape],
      placed?.scale ?? 1,
      extent?.halfHeight ?? 0,
      EGG_CHUNK[egg.id],
    );
  };

  /**
   * One step of the about strands' answer to the sound: the levels eased
   * toward the latest, each strand's phase moved on. A still has none
   * (REQ-A11Y-03), so its strands are as drawn.
   */
  const stepAudio = (seconds: number) => {
    audio = still ? [...SILENT] : easeLevels(audio, audioTarget, seconds);
    phases = stepPhases(phases, audio, seconds);
    simulation.setStrands(strandLifts(audio), phases);
  };

  // frameSeconds: the frame's own length, which seconds may be capped from.
  const step = (seconds: number, frameSeconds = seconds) => {
    elapsedSeconds += seconds;
    stepLetGo(seconds);
    followed.release = follow(
      followed.release,
      targets.release,
      seconds,
      RELEASE_FOLLOW_SECONDS,
    );
    followed.push = follow(
      followed.push,
      targets.push,
      seconds,
      PUSH_FOLLOW_SECONDS,
    );
    followed.light = follow(
      followed.light,
      lightTarget,
      seconds,
      LIGHT_FOLLOW_SECONDS,
    );
    followed.white = follow(
      followed.white,
      whiteTarget,
      seconds,
      LIGHT_FOLLOW_SECONDS,
    );
    followed.swirl = follow(
      followed.swirl,
      swirlShows(story?.chapter ?? null, pointer.active, still) ? 1 : 0,
      seconds,
      SWIRL_FOLLOW_SECONDS,
    );
    followed.frame = follow(
      followed.frame,
      story?.chapter === "work" && stages.work !== undefined ? 1 : 0,
      seconds,
      FRAME_FOLLOW_SECONDS,
    );
    // The centres move like the camera, so a jump to a new layout or the
    // change from the work chapter's stage to the whole frame glides
    // (REQ-SCR-05).
    for (const key of [
      "dotX",
      "dotY",
      "dotSwell",
      "shapeX",
      "shapeY",
    ] as const) {
      followed[key] = follow(
        followed[key],
        centre[key],
        seconds,
        PUSH_FOLLOW_SECONDS,
      );
    }
    stepTrail(seconds);
    stepEgg(seconds);
    stepRipple(seconds);
    stepAudio(seconds);
    stepCarry(frameSeconds);
    // A still holds the dot at rest (REQ-A11Y-03).
    simulation.pulse.value = still
      ? 0
      : Math.sin((2 * Math.PI * elapsedSeconds) / PULSE_SECONDS);
    showFollowed();
    simulation.stepSeconds.value = seconds;
    simulation.elapsedSeconds.value = elapsedSeconds;
    // The flow clock runs only once the release this step simulates is
    // complete (story.ts, flowClockStep). It holds while an egg plays, so no
    // line wraps a particle the egg has taken back to its start, and while a
    // gather does, so none is pulled across the screen to its line's far end.
    const holdsFlow = egg !== null || carrying?.type === "gather";
    simulation.advanceFlow(holdsFlow ? 0 : seconds, followed.release);
    placeSky();
    void renderer.compute(simulation.update);
    steps += 1;
  };

  // The contact sky's stars and lines for this step, while the sky shows:
  // placed for the page's view on the screen's CSS size, the horizon where
  // the page puts it or the sky band's own (sky.ts skyFrame), then carried
  // to the focus plane.
  const placeSky = () => {
    if (targets.sky <= 0) return;
    const { width, height } = cssSize();
    const horizon = skyView?.horizon ?? null;
    const frame =
      horizon === null ? skyFrame(width, height) : { width, height, horizon };
    simulation.skyPixel.value = (2 * view.halfWidth) / width;
    skyField.update(
      skyView ?? {
        at: Date.now(),
        turn: 0,
        tilt: 0,
        horizon: null,
        reveal: [],
        trace: null,
      },
      frame,
      (x, y) => ({
        x: ((x / width) * 2 - 1) * view.halfWidth,
        y: (1 - (y / height) * 2) * view.halfHeight,
      }),
    );
  };

  // One step of no length with reseat on puts every particle on its target
  // with no speed; the settle steps after it start from there. The flow
  // clock starts again with it, so a still is the same each time.
  const seat = () => {
    seatPending = false;
    elapsedSeconds = 0;
    phases = [...SILENT];
    simulation.resetFlow();
    seatTrail();
    simulation.reseat.value = 1;
    step(0);
    simulation.reseat.value = 0;
    steps = 0;
  };

  const draw = () => {
    if (halftone === null) {
      renderer.render(field.scene, field.camera);
    } else {
      halftone.render(renderer, field.scene, field.camera);
      // The first draw builds the field's own pipelines; the passes'
      // are built beside them, in the background, so the first time each
      // pass is drawn live costs no frame (passes.ts, warm; D-124).
      if (passes !== null && !passesWarmed) {
        passesWarmed = true;
        passes.warm(renderer, field.camera);
      }
      // Laid out at every draw, from the canvas's size at that moment.
      const laid =
        passes === null || cards === null
          ? []
          : layoutCards(cards, tier, bufferWidth, bufferHeight, bufferRatio);
      if (laid.length > 0) passes?.render(renderer, laid, field.camera);
    }
    frames += 1;
  };

  const bufferAspect = () => bufferWidth / bufferHeight;

  // What a calm field still owes the screen from the commands of this task:
  // a seat on a new stage, a settle toward a new still, and a plain redraw
  // for pass cards that moved. The page sends the work stage and the story
  // together, so all wait for one microtask and the field is settled and
  // drawn once for the lot (REQ-A11Y-03).
  const owed = { reseat: false, settle: false, redraw: false };
  let owedQueued = false;

  /** Puts a calm field on the stage it owes, before it is settled. */
  const payReseat = () => {
    if (!owed.reseat) return;
    owed.reseat = false;
    jumpCentres();
    showFollowed();
    seat();
  };

  // A frozen field cannot flow to the homes of a new frame shape, so it is
  // put on its targets and settled again, the way a fresh load at that shape
  // starts.
  const fitStill = () => {
    const aspect = bufferAspect();
    if (seatPending || Math.abs(aspect / seatedAspect - 1) > RESEAT_BEYOND) {
      seat();
      seatedAspect = aspect;
    }
    while (steps < SETTLE_STEPS) step(MAX_STEP_SECONDS);
  };

  /**
   * Calm shows one still per chapter, and per study in the work chapter.
   * When that still changes, the field is aimed at the new one and settled
   * from where it is; nothing else redraws it.
   */
  const aimStill = () => {
    const key = currentCalmKey();
    if (key === stillKey) return false;
    const next = calmTargets();
    const changed = !sameTargets(next, targets);
    aim(next, true);
    stillKey = key;
    if (changed) steps = 0;
    return changed;
  };

  /** The field glides from the calm frame to wherever the page is now. */
  const leaveStill = () => {
    if (still) aim(liveTargets(), false);
    still = false;
    stillKey = null;
  };

  /**
   * Settles and draws a calm field once for what this task's commands owe
   * it. A field that something else settled in the meantime (a resize, a
   * still drawn) owes nothing more and is not drawn again.
   */
  const payStill = () => {
    owedQueued = false;
    const isOwed = owed.reseat || owed.settle || owed.redraw;
    const redraw = owed.redraw;
    owed.settle = false;
    owed.redraw = false;
    if (!isOwed || !still || disposal !== null || loss.message !== null) {
      owed.reseat = false;
      return;
    }
    try {
      payReseat();
      const settling = steps < SETTLE_STEPS;
      // Cards that moved over a settled still redraw it as it is: the
      // particles do not step, so only the cards change (REQ-A11Y-03).
      if (!settling && !redraw) return;
      if (settling) fitStill();
      // A hidden canvas is drawn when it is shown again (the observer).
      if (!unseen) draw();
    } catch (error) {
      fail(error);
    }
  };

  const owe = (part: keyof typeof owed) => {
    owed[part] = true;
    if (owedQueued) return;
    owedQueued = true;
    queueMicrotask(payStill);
  };

  // A throw from the renderer ends this runtime the way a lost device does:
  // the loop would otherwise throw again on every frame with nobody told.
  const fail = (error: unknown) => {
    if (loss.message !== null) return;
    loss.message = error instanceof Error ? error.message : String(error);
    loss.report?.();
  };

  const adapt = (frameMs: number) => {
    frameTimes.push(frameMs);
    if (frameTimes.length > FRAME_WINDOW) frameTimes.shift();

    sinceAdaptMs += frameMs;
    if (sinceAdaptMs < ADAPT_EVERY_MS) return;

    const next = nextResolution(resolution, {
      medianFrameMs: median(frameTimes),
      recentFrameMs: median(frameTimes.slice(-RECENT_FRAMES)),
      elapsedMs: sinceAdaptMs,
      devicePixelRatio: window.devicePixelRatio,
    });
    sinceAdaptMs = 0;
    // Frame times from the old ratio say nothing about the new one.
    if (next.pixelRatio !== resolution.pixelRatio) frameTimes.length = 0;
    resolution = next;
  };

  const frame = (time: number) => {
    try {
      // A new ratio waits for the next frame, so the buffer is never cleared
      // between a draw and the browser showing it.
      if (resolution.pixelRatio !== bufferRatio) applySize();

      timer.update(time);
      if (seatPending) seat();
      const frameSeconds = Math.max(timer.getDelta(), 0);
      step(Math.min(frameSeconds, MAX_STEP_SECONDS), frameSeconds);
      draw();
    } catch (error) {
      fail(error);
      return;
    }
    // A running field follows its homes by itself.
    seatedAspect = bufferAspect();

    // Read before onFrame runs: the caller may pause, run or dispose in it.
    const previous = previousFrameTime;
    previousFrameTime = time;
    if (previous === null) return;

    const frameMs = time - previous;
    adapt(frameMs);
    options.onFrame(frameMs);
  };

  const pause = () => {
    if (!running) return;
    running = false;
    // Clears the callback only: three keeps its own idle frame loop until
    // the renderer is disposed (r187, Animation).
    void renderer.setAnimationLoop(null);
  };

  const observer = new ResizeObserver(() => {
    try {
      const wasUnseen = unseen;
      const resized = applySize();
      // A canvas that is shown again at its old size keeps its buffer, but
      // nothing draws on it while the loop is off.
      const shownAgain = wasUnseen && !unseen && !running;
      // A frame that was on screen is drawn again at once, because the new
      // buffer is blank: a paused or calm field would otherwise stay empty.
      if (!resized && !shownAgain) return;
      if (frames === 0 || loss.message !== null) return;
      if (still) fitStill();
      draw();
    } catch (error) {
      fail(error);
    }
  });

  // Each part is freed even when the one before it throws, and the renderer
  // goes last, because the parts above belong to it.
  const releaseParts = () => {
    const parts: Array<() => void> = [
      pause,
      () => simulation.update.dispose(),
      () => field.material.dispose(),
      () => field.velocity?.dispose(),
      () => halftone?.dispose(),
      () => passes?.dispose(),
      () => simulation.positions.value.dispose(),
      () => simulation.velocities.value.dispose(),
      () => simulation.seeds.value.dispose(),
      () => simulation.carry.targets.dispose(),
      () => shapes.dispose(),
      () => skyField.dispose(),
      () => timer.dispose(),
      () => observer.disconnect(),
    ];
    for (const free of parts) {
      try {
        free();
      } catch {
        // A part that cannot be freed must not keep the rest alive.
      }
    }
  };

  try {
    observer.observe(canvas);
    applySize();
  } catch (error) {
    releaseParts();
    throw error;
  }

  const release = async () => {
    releaseParts();
    await renderer.dispose();
  };

  loss.report = () => {
    if (disposal !== null) return;
    pause();
    options.onLost(loss.message ?? "");
  };

  return {
    backend,
    particleCount,
    look,
    run() {
      if (running || disposal !== null || loss.message !== null) return;
      running = true;
      leaveStill();
      applyPointer();
      previousFrameTime = null;
      // The time spent paused is not simulated.
      timer.reset();
      void renderer.setAnimationLoop(frame);
    },
    pause,
    drawStill() {
      if (disposal === null && loss.message === null) {
        still = true;
        applySize();
        // Calm ends an egg at once, and the still is the story's own: its
        // particles are seated and settled again, wherever the egg left them.
        if (egg !== null) {
          endEgg();
          seatPending = true;
        }
        // And a carry, wherever it had the particles (REQ-A11Y-03).
        if (carrying !== null) {
          endCarry();
          seatPending = true;
        }
        // Calm ends a ripple at once too. It moved no particle, only where
        // each was drawn, so the still needs no new seat for it.
        endRipple();
        applyPointer();
        // The still pays what the field owes, so the microtask finds nothing.
        // It draws the pass cards with it.
        payReseat();
        owed.settle = false;
        owed.redraw = false;
        aimStill();
        fitStill();
        draw();
      }
      // Nothing above waits, so the frame is drawn in the caller's own task.
      return Promise.resolve();
    },
    setPointer(x, y, active) {
      pointer.x = x;
      pointer.y = y;
      pointer.active = active;
      applyPointer();
    },
    setStory(chapter, progress) {
      if (disposal !== null || loss.message !== null) return;
      // The first chapter a field hears is where it starts: nothing of it is
      // on screen to glide from. The controller sends it before the first
      // frame, or, after the tier 1 probe, while the probe's frames of the
      // ambient field are still on a hidden canvas (controller.ts, adopt).
      const fresh = story === null || seatPending;
      const hadMark = hasMark();
      story = { chapter, progress };
      if (!still) {
        const before = { ...centre };
        turnMark(hadMark);
        aim(liveTargets(), fresh);
        if (fresh) {
          seatPending = true;
          return;
        }
        // The hero's glide moves the dot a little on every scroll frame:
        // taken at once, it keeps to the scroll; a jump glides.
        takeSmallMoves(before, DOT_PAIR);
        // Coming into the making-of with its frame already sent, the mark
        // forms anew: gathered from the flow into the frame, as when the
        // frame comes (setStage), not glided in from the last shape's
        // centre with a trail drawn ahead of it.
        if (!hadMark && hasMark() && letGo === null) {
          followed.shapeX = centre.shapeX;
          followed.shapeY = centre.shapeY;
          seatTrail();
        }
        return;
      }
      // A calm field is drawn again only for a new chapter or study, never
      // for a scroll inside one (REQ-A11Y-03), and once for a stage and a
      // story sent together.
      if (aimStill()) owe("settle");
    },
    setStage(next) {
      if (disposal !== null || loss.message !== null) return;
      // The making-of forms its mark only while the pass viewer's
      // frame is sent to stay (story.ts, formsMark), so a making-of stage that
      // comes or goes changes what the field forms, not only where.
      const hadMark = hasMark();
      stages = next;
      markStage = next["making-of"] ?? markStage;
      const reaim = hasMark() !== hadMark;
      const before = { ...centre };
      if (reaim && !still) {
        turnMark(hadMark);
        aim(liveTargets(), seatPending);
      } else refit();
      takeSmallMoves(before);
      if (reaim && !still && hasMark() && letGo === null) {
        // A mark that forms anew is gathered from the flow into its frame:
        // its particles fly there for real, with no trail to draw ahead.
        followed.shapeX = centre.shapeX;
        followed.shapeY = centre.shapeY;
        seatTrail();
      }
      // Before its first story a field has nothing on screen to glide from.
      if (story === null || seatPending) {
        jumpCentres();
        showFollowed();
        return;
      }
      if (!still) return;
      // A calm field cannot glide: it is put where the new stage wants it
      // and drawn again once (REQ-A11Y-03), with any story sent with it.
      // One whose mark came or went is aimed at its new still first.
      if (reaim) aim(calmTargets(), true);
      owe("reseat");
    },
    setPasses(next) {
      if (disposal !== null || loss.message !== null) return;
      const copied = copyCards(next);
      if (sameCards(copied, cards)) return;
      cards = copied;
      // A running field draws them with its next frame; a still is drawn
      // again as it is, once for every command of this task, so its cards
      // keep to the page while it scrolls.
      if (still) owe("redraw");
    },
    setSky(next) {
      if (disposal !== null || loss.message !== null) return;
      // Kept for the next step. A calm field holds its still: the page sends
      // the frozen moment and no lines while calm (REQ-A11Y-03). Calm turned
      // on in the contact chapter draws its still from the last live view,
      // the head turned and the lines drawn; the calm view comes a frame
      // later, and the still is put on it and drawn again, once: the page
      // then sends the same frozen view every frame, which changes nothing.
      const changed = !sameSky(skyView, next);
      skyView =
        next === null
          ? null
          : {
              ...next,
              reveal: [...next.reveal],
              trace: next.trace === null ? null : { ...next.trace },
            };
      if (still && changed && targets.sky > 0) owe("reseat");
    },
    playEgg(id) {
      // Only a running field plays one, and only one at a time; a still,
      // calm's, ignores it (types.ts, Engine.playEgg), and so does a field
      // a carry has: the page it was sent from has gone.
      if (disposal !== null || loss.message !== null) return;
      if (!running || still || egg !== null || carrying !== null) return;
      if (!isEgg(id)) return;
      egg = { id, seconds: 0 };
    },
    ripple() {
      // Only a running field plays one; a still, calm's, ignores it. A call
      // while one plays is ignored as well: starting again would snap the
      // ring back to the middle of the screen (types.ts, Engine.ripple). A
      // carried field ignores it too.
      if (disposal !== null || loss.message !== null) return;
      if (!running || still || rippleClock !== null || carrying !== null) {
        return;
      }
      rippleClock = 0;
    },
    carry(move) {
      if (disposal !== null || loss.message !== null) return;
      const clean = cleanCarry(move);
      if (clean === undefined) return;
      // null ends any carry at once, and the field is the story's again from
      // its next step (types.ts, Engine.carry).
      if (clean === null) {
        if (carrying !== null) {
          endCarry();
          seatPending = true;
        }
        return;
      }
      // While calm is on the controller sends none (REQ-A11Y-03). A still
      // left from calm that has since been turned off, on a page where the
      // field is out of view, plays it as a paused field does, once it runs.
      leaveStill();
      // A carry takes every particle: an egg or a ripple ends where it is.
      if (egg !== null) endEgg();
      endRipple();
      if (letGo !== null) {
        endLetGo();
        aim(liveTargets(), false);
      }
      // A move starts from wherever the last one has the particles: one
      // still under way hands on its light, its dot and its lattice; one
      // that has not stepped yet, what it was to start from; a held end, the
      // dark. A gather with none under way starts from beyond the screen's
      // edges, dark.
      const waiting = carrying?.first === true ? carrying : null;
      const underWay =
        waiting !== null ? !waiting.seat : carrying !== null && !carryNow.done;
      const from =
        carrying === null
          ? CARRY_REST
          : waiting !== null
            ? waiting.from
            : underWay
              ? carryFrom(carryNow)
              : CARRY_DARK;
      if (clean.type === "reform") placeTargets(clean);
      const seat = clean.type === "gather" && !underWay;
      carrying = {
        type: clean.type,
        clock: 0,
        from: seat ? CARRY_DARK : from,
        first: true,
        seat,
        centred: false,
      };
    },
    setAudio(levels) {
      if (disposal !== null || loss.message !== null) return;
      // Kept for the steps, which ease toward it and ignore it while still.
      audioTarget = cleanLevels(levels);
    },
    dispose() {
      disposal ??= release();
      return disposal;
    },
  };
}

/** Whether two sky views from the page would place the same sky. */
function sameSky(a: SkyView | null, b: SkyView | null): boolean {
  if (a === null || b === null) return a === b;
  if (
    a.at !== b.at ||
    a.turn !== b.turn ||
    a.tilt !== b.tilt ||
    a.horizon !== b.horizon ||
    a.reveal.length !== b.reveal.length ||
    a.reveal.some((value, index) => value !== b.reveal[index])
  ) {
    return false;
  }
  if (a.trace === null || b.trace === null) return a.trace === b.trace;
  return (
    a.trace.constellation === b.trace.constellation &&
    a.trace.done === b.trace.done &&
    a.trace.partial === b.trace.partial &&
    a.trace.flash === b.trace.flash
  );
}

export const createRuntime: RuntimeFactory = async (options) => {
  // A fresh options object for every renderer: the constructor writes its
  // WebGL2 fallback into the object it is given. powerPreference reaches the
  // WebGPU adapter request only, and is left out where Chrome ignores it with
  // a warning (environment.ts, adapterPowerPreference).
  const renderer = new WebGPURenderer({
    canvas: options.canvas,
    antialias: false,
    forceWebGL: options.backend === "webgl2",
    powerPreference: adapterPowerPreference(),
  });

  const loss: Loss = { message: null, report: null };

  // A lost device or context ends this renderer for good: r187 has no way
  // back. The default handler sets the flag that stops its render and
  // compute calls, so it still runs, as a method of the renderer.
  const markLost = renderer.onDeviceLost;
  renderer.onDeviceLost = (info) => {
    markLost.call(renderer, info);
    if (loss.message !== null) return;
    loss.message = info.message;
    loss.report?.();
  };

  // init() falls back to WebGL2 by itself when WebGPU fails to start and
  // rejects only when WebGL2 fails too. Nothing of ours exists yet, and
  // dispose() would only wait on the same rejected promise, so a rejection
  // passes straight to the caller.
  await renderer.init();

  try {
    if (loss.message !== null) throw new Error(loss.message);
    // The halftone needs a half-float target it can draw to and blend; a
    // device that cannot gets the soft field, never an empty one.
    const works =
      options.look === "halftone" && (await halftoneWorks(renderer));
    if (loss.message !== null) throw new Error(loss.message);
    // The contact sky's catalogue, by dynamic import: the page loads the
    // same chunk for its names (D-146), so it is downloaded once. A chunk
    // that fails to load leaves the contact chapter without stars, never
    // the page without its field.
    const catalogue = await loadSkyCatalogue();
    if (loss.message !== null) throw new Error(loss.message);
    return startRuntime(
      renderer,
      options,
      loss,
      liveLook(options.look, works),
      catalogue,
    );
  } catch (error) {
    await renderer.dispose();
    throw error;
  }
};
