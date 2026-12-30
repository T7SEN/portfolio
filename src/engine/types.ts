// The engine's contract. React sends the commands on Engine and hears back
// only the events below (REQ-ENG-03): ready, tier chosen, frame rate and the
// two loading signals the home page's loader moves on. This file imports only
// types, which compile away, so app code can read it without pulling three.js
// into the first load.

import type { AudioLevels, EggId, PassId } from "./story";

export type { AudioLevels, EggId, PassId };

export type Tier = 1 | 2 | 3;

/** The tiers that draw a live field. */
export type GpuTier = 1 | 2;

export type Backend = "webgpu" | "webgl2";

export type ChapterId =
  "hero" | "bloom" | "work" | "making-of" | "about" | "contact";

/** Why the engine settled on a tier. Sent with every tierChosen event. */
export type TierReason =
  // Decided before any renderer exists.
  | "forced"
  | "save-data"
  | "phone"
  | "no-webgpu"
  | "no-adapter"
  | "fallback-adapter"
  | "adapter-limits"
  // Decided by the tier 1 probe.
  | "probe-pass"
  | "probe-slow"
  | "probe-failed"
  // Decided by a failure.
  | "webgpu-init-fallback"
  | "no-backend"
  | "device-lost";

/**
 * How the live field is drawn. halftone: particles splat into a coarse
 * density target and one dot is drawn per cell. soft: each particle drawn as
 * a soft sprite, the fallback where a half-float target cannot be rendered.
 */
export type FieldLook = "halftone" | "soft";

export type EngineEvent =
  // particles: how many the live field draws; 0 for the tier 3 still.
  // look: how the live field draws, sent with every live tier and absent
  // for the tier 3 still; the making-of's live passes need the halftone.
  | { type: "ready"; tier: Tier; particles: number; look?: FieldLook }
  | { type: "tierChosen"; tier: Tier; reason: TierReason }
  | { type: "frameRate"; fps: number }
  // A renderer has started on its own canvas and can draw: sent once for
  // each runtime the engine builds, with the backend that is live, so twice
  // when a slow tier 1 probe hands over to WebGL2. Never sent on tier 3.
  | { type: "rendererStarted"; backend: Backend }
  // The tier 1 probe has opened its window, which closes after durationMs
  // of visible time: the only loading step with a known length. Sent again
  // when a hidden tab restarts the window from nothing. Never sent where no
  // probe runs (tier 2 by the decision table, tier 3, a forced tier).
  | { type: "probeStarted"; durationMs: number };

export type EngineListener = (event: EngineEvent) => void;

/**
 * A part of the screen a chapter's focus sits in, in normalised device
 * coordinates: x and y are its centre, -1 to 1 with y up, and the halves are
 * its half width and height on the same scale (the whole screen is 1 and 1).
 * The page measures it from its own layout, so it follows the text in either
 * reading direction.
 */
export interface Stage {
  x: number;
  y: number;
  halfWidth: number;
  halfHeight: number;
  /**
   * The making-of's only: the frame is leaving the screen or not there yet, so
   * no mark forms in it. A mark that stands in it is let go, and rides with the
   * frame while its particles leave.
   */
  leaving?: boolean;
}

/**
 * The stages the page has measured. hero: the dot's place beside the headline,
 * its centre the dot's and its halves the halo's reach; the bloom grows from
 * there. work: the frame of the study row in view, sent again on every scroll
 * frame while the row moves, and each shape forms inside it. making-of: the
 * pass viewer's frame, sent again on every scroll frame while it moves; the T7
 * mark forms inside it, and each strip of it shows its own pass of the mark.
 * Marked leaving while less than most of the frame is on the screen, but for a
 * moment after the mark had formed (mark-hold.ts). Absent while none of it is,
 * and where nothing is drawn live in it (calm mode, tier 3). The making-of
 * chapter is the ambient flow in both cases, once the mark has let go. Any
 * other chapter uses the whole screen; the contact sky places its stars on
 * its own band (D-146, SkyView).
 */
export type Stages = Partial<Record<ChapterId, Stage>>;

/** A point in normalised device coordinates: -1 to 1 on both axes, y up. */
export interface Point {
  x: number;
  y: number;
}

/**
 * One card the field draws a pass in, as the page lays it out (a strip of the
 * making-of's frame): the four corners of its face in normalised device
 * coordinates, in the order top left, top right, bottom right, bottom left of
 * the face. The card shows its pass of the part of the frame right behind its
 * face, one to one: the strip's share of the T7 mark that forms in the
 * viewer's frame (Stages, making-of). The page lays every face flat; a face
 * turned in 3D keeps its pass on it the right way round (a projective map) and
 * shows the box round its corners.
 */
export interface PassCard {
  pass: PassId;
  corners: readonly [Point, Point, Point, Point];
  /**
   * The face's own size in CSS pixels, as it stands unturned, for the radius
   * of its corners on its own plane. Without it the corners are square.
   */
  size?: { width: number; height: number };
  /**
   * The radius of the face's corners in CSS pixels, on its own plane: the
   * field draws nothing past it. None or 0 draws square corners.
   */
  radius?: number;
}

/**
 * The contact chapter's sky as the page sees it (D-146, D-147), worked out
 * on the page from src/engine/sky/sky.ts and sent on every frame while the
 * chapter is near. The engine places the stars from it; nothing comes back.
 */
export interface SkyView {
  /** The moment the sky shows, in ms since 1970: frozen while calm. */
  at: number;
  /** The head turn in degrees: right and up are positive (sky.ts headTurn). */
  turn: number;
  tilt: number;
  /**
   * The horizon's height from the screen's top in CSS pixels on this frame;
   * null for the sky band's own (sky.ts skyFrame).
   */
  horizon: number | null;
  /** How far each constellation's lines show, 0 to 1, by catalogue index. */
  reveal: readonly number[];
  /**
   * The constellation the message traces, by catalogue index, how many of
   * its lines are done, how much of the next shows (0 to 1) and the flash
   * after Send (0 to 1); null while nothing is written.
   */
  trace: {
    constellation: number;
    done: number;
    partial: number;
    flash: number;
  } | null;
}

/**
 * One line of a study page's title as the page lays it out: its words and
 * the box of those words on the screen (the line's own text, measured with a
 * Range, not the block it sits in), as a Stage. The engine draws the words
 * with the title's font and fits them inside the box, keeping their shape.
 */
export interface CarryLine {
  text: string;
  stage: Stage;
}

/**
 * The title a re-form lands in: its lines, and the CSS font they are set in
 * as the canvas takes it, read from the page so the letters match, for
 * example "700 48px Unbounded".
 */
export interface CarryTitle {
  lines: readonly CarryLine[];
  font: string;
}

/**
 * The field carrying a page change (REQ-MOT-02, REQ-MOT-03). scatter: the
 * field flies outward from where it is, away from the hero's dot while the
 * dot shows and from the middle of the screen otherwise, and fades out.
 * reform: it flies into the study page's title and, when picture is not
 * null, a filled dot grid inside the picture's box, lands, then fades.
 * gather: it flies into what the story shows, from where it is when a carry
 * was still under way, else from beyond the screen's edges, and is then the
 * field as normal. Their lengths are CARRY_SCATTER_MS, CARRY_REFORM_MS and
 * CARRY_GATHER_MS (story.ts).
 */
export type CarryMove =
  | { type: "scatter" }
  | { type: "reform"; title: CarryTitle; picture: Stage | null }
  | { type: "gather" };

export interface Engine {
  /**
   * Picks the tier and starts the field inside the host. Resolves once
   * `ready` has been sent. It never rejects: a failure becomes a lower tier
   * and a tierChosen event that says why (REQ-ENG-08).
   */
  start(): Promise<void>;
  /**
   * Forces a tier for the rest of the visit (REQ-TIER-04), or with null
   * hands the choice back to the decision table and the probe, as on a
   * first load (the palette's Auto).
   */
  setTier(tier: Tier | null): void;
  /** Scroll position: the chapter in view and how far through it, 0 to 1. */
  setStory(chapter: ChapterId, progress: number): void;
  /**
   * Where the hero's dot sits, where the work chapter's shapes form and where
   * the making-of's T7 mark forms (the pass viewer's frame), from the page's
   * layout. Sent again when the layout changes and on every scroll frame while
   * the work row or that frame moves; each call replaces the last. A stage
   * that moves a little between frames is taken at once, so a shape stays
   * inside its frame while the page scrolls; a work frame's jump, such as the
   * next row, glides (REQ-SCR-05). In the making-of every move is taken at
   * once, however long, so the mark never leaves its strips. The making-of
   * forms its mark only while its stage is sent and not leaving, gathered from
   * the flow into its frame whenever it forms anew; after that its particles
   * let go one by one, over MARK_LET_GO_SECONDS (runtime/story.ts).
   */
  setStage(stages: Stages): void;
  /**
   * The making-of pass viewer (REQ-ENG-09): the cards to draw a live pass in,
   * the live strips, measured from the page's layout and sent again on every
   * scroll frame while they move; each call replaces the last. null when the
   * viewer is off screen, so the passes cost nothing elsewhere. The engine
   * draws only the passes LIVE_PASSES lists for its tier (story.ts) and
   * ignores the rest; the page shows a still of each pass the engine does not
   * draw.
   */
  setPasses(cards: readonly PassCard[] | null): void;
  /**
   * The contact sky (D-147): the page's view of it, sent on every frame while
   * the contact chapter is near, null when it is away; each call replaces
   * the last. The engine draws the stars and lines it says.
   */
  setSky(view: SkyView | null): void;
  /**
   * Plays one easter egg (story.ts EGGS, REQ-NAV-05) over whatever the story
   * shows, then hands the field back to it. Only a live tier with calm off
   * plays it; tier 3 and calm ignore it, and so does a call while an egg
   * still plays. Nothing comes back: the page reads the tier and calm from
   * its own stores before it sends one.
   */
  playEgg(egg: EggId): void;
  /**
   * Sends one ripple across the field from the middle of the screen
   * (REQ-FORM-05): a ring that pushes each particle outward a little and
   * lifts its light as it passes, gone in under 2 s, after which the field
   * is exactly what the story shows. Only a live tier with calm off plays
   * it; tier 3, calm and a paused field ignore it, and so does a call while
   * one still plays. Nothing comes back: the page reads the tier and calm
   * from its own stores before it sends one.
   */
  ripple(): void;
  /**
   * The field carries a page change (CarryMove; REQ-MOT-02, REQ-MOT-03):
   * scatters when the page leaves home, re-forms into a study page's title
   * and picture, gathers when the page comes home. A new move starts from
   * wherever the last one has the particles. null ends any carry at once and
   * puts the field back on the story. A scatter or a re-form holds its end,
   * the field dark, until the next move or null; a gather ends by itself.
   * Only a settled tier 1 or 2 field plays one, running or paused (a paused
   * field plays it once it runs again); tier 3, calm, a field still in its
   * probe and a disposed engine ignore it, and nothing is kept for a later
   * runtime. Nothing comes back: the page times the move by the lengths in
   * story.ts.
   */
  carry(move: CarryMove | null): void;
  /**
   * The sound's band levels while sound is on (REQ-SND-03), sent on every
   * frame by the page's sound module; null when sound is off. The about
   * chapter's strands follow them; calm and tier 3 ignore them.
   */
  setAudio(levels: AudioLevels | null): void;
  /** Pointer in normalised device coordinates: -1 to 1 on both axes, y up. */
  setPointer(x: number, y: number, active: boolean): void;
  /** Calm mode and reduced motion: the field freezes to one still frame. */
  setCalm(on: boolean): void;
  /** Subscribes to the events. Returns the unsubscribe function. */
  on(listener: EngineListener): () => void;
  /** Teardown, not a feature command. Awaits the renderer's own dispose. */
  dispose(): Promise<void>;
}

/** What the tier decision reads from the device. Faked in unit tests. */
export interface Environment {
  /** navigator.connection.saveData or the prefers-reduced-data query. */
  saveData: boolean;
  /** The primary pointer is coarse: a phone or a tablet (REQ-TIER-02). */
  coarsePointer: boolean;
  /** navigator.gpu exists. */
  hasWebGpu: boolean;
  /** Null when requestAdapter returned null, failed or was never asked. */
  adapter: AdapterFacts | null;
}

export interface AdapterFacts {
  isFallbackAdapter: boolean;
  maxStorageBufferBindingSize: number;
  maxBufferSize: number;
}

/** The first step of the tier decision, taken before three.js is loaded. */
export type TierDecision =
  | { kind: "still"; reason: TierReason }
  | { kind: "webgl2"; reason: TierReason }
  | { kind: "probe" }
  | { kind: "webgpu"; reason: TierReason };

export type ProbeVerdict = "pass" | "slow" | "failed";

export interface EngineOptions {
  /** Starts frozen when the visitor asked for reduced motion. */
  calm?: boolean;
  /**
   * Skips the decision table: the tier the visitor chose in the palette, or
   * the development page's own.
   */
  forcedTier?: Tier;
  /** Replaces a tier's particle count. The development page uses it. */
  particleCount?: number;
  /** Asks for the soft field. The development page uses it (?look=soft). */
  look?: FieldLook;
  /** Replaced by fakes in unit tests. */
  environment?: () => Promise<Environment>;
  loadRuntime?: () => Promise<RuntimeFactory>;
}

// Below: the seam between the controller, which holds no three.js, and the
// runtime, which holds all of it and loads after first content (REQ-PERF-04).

export interface RuntimeOptions {
  canvas: HTMLCanvasElement;
  /**
   * The backend asked for. Asking for webgpu can still give webgl2, because
   * the renderer falls back by itself when WebGPU fails to start; read
   * Runtime.backend for the one that is live.
   */
  backend: Backend;
  /** Particles for whichever backend is live after the renderer starts. */
  particleCount: Record<Backend, number>;
  /**
   * The look asked for. Asking for halftone can still give soft, when a
   * half-float target cannot be rendered; read Runtime.look for the one
   * that is live.
   */
  look: FieldLook;
  /** Called after each drawn frame with the time since the one before, in ms. */
  onFrame(frameMs: number): void;
  /** The device or context is gone for good; the runtime must be disposed. */
  onLost(message: string): void;
}

export interface Runtime {
  readonly backend: Backend;
  readonly particleCount: number;
  readonly look: FieldLook;
  /** Starts or resumes the frame loop. Safe to call twice. */
  run(): void;
  /** Stops simulating and drawing. Safe to call twice. */
  pause(): void;
  /** Settles the field without drawing it, then draws exactly one frame. */
  drawStill(): Promise<void>;
  setPointer(x: number, y: number, active: boolean): void;
  setStory(chapter: ChapterId, progress: number): void;
  setStage(stages: Stages): void;
  setPasses(cards: readonly PassCard[] | null): void;
  setSky(view: SkyView | null): void;
  playEgg(egg: EggId): void;
  ripple(): void;
  carry(move: CarryMove | null): void;
  setAudio(levels: AudioLevels | null): void;
  dispose(): Promise<void>;
}

/** Rejects when neither backend can start on the canvas. */
export type RuntimeFactory = (options: RuntimeOptions) => Promise<Runtime>;
