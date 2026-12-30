import { EGGS } from "@/engine/story";
import type {
  AudioLevels,
  CarryMove,
  ChapterId,
  EggId,
  Engine,
  PassCard,
  Point,
  SkyView,
  Stage,
  Stages,
} from "@/engine/types";

/**
 * What the page drives: the engine's story, stage, passes, sky, pointer,
 * egg, ripple, carry and audio commands, and the veil, which the engine
 * session lays over the field (it never reaches the engine). A veil of null
 * is the session's own default.
 */
export type StoryTarget = Pick<
  Engine,
  | "setStory"
  | "setStage"
  | "setPasses"
  | "setSky"
  | "setPointer"
  | "playEgg"
  | "ripple"
  | "carry"
  | "setAudio"
> & {
  setVeil(veil: number | null): void;
};

export type StoryState = { chapter: ChapterId; progress: number };
export type PointerState = { x: number; y: number; active: boolean };

export type StoryBridge = {
  /** The chapter in view and how far through it, clamped to 0 to 1. */
  setStory(chapter: ChapterId, progress: number): void;
  /** Where the dot and the work chapter's shapes sit, from the layout. */
  setStage(stages: Stages): void;
  /**
   * The making-of strips the field draws a pass in, null when there are
   * none. A card with a corner that is not a finite number is left out.
   */
  setPasses(cards: readonly PassCard[] | null): void;
  /**
   * The contact sky as the page sees it (D-147), null when the chapter is
   * away. For a view whose moment, turn or tilt is not a finite number null
   * is sent in its place, so the sky goes back to the engine's own moment.
   */
  setSky(view: SkyView | null): void;
  /** Normalised device coordinates, -1 to 1 on both axes, y up. */
  setPointer(x: number, y: number, active: boolean): void;
  /** The veil's strength over the field, 0 to 1; null for the default. */
  setVeil(veil: number | null): void;
  /**
   * One easter egg (REQ-NAV-05), handed to the target connected now and to
   * no later one: an egg is a moment, not a state. An id that is not an egg
   * is dropped.
   */
  playEgg(egg: EggId): void;
  /**
   * Calls the listener with each egg handed to the engine, after it has it.
   * Returns the unsubscribe.
   */
  onEgg(listener: (egg: EggId) => void): () => void;
  /**
   * One ripple across the field (REQ-FORM-05), handed to the target
   * connected now and to no later one: a moment, as an egg is.
   */
  ripple(): void;
  /**
   * The field carrying a page change (REQ-MOT-02, REQ-MOT-03), or null to
   * end one, handed to the target connected now and to no later one: a
   * moment, as a ripple is. A re-form keeps only its title lines and
   * picture with finite numbers, and with no line left it is dropped.
   */
  carry(move: CarryMove | null): void;
  /**
   * The sound's band levels while sound is on, null when it is off
   * (REQ-SND-03). Each level is clamped to 0 to 1, and one that is not a
   * finite number becomes 0.
   */
  setAudio(levels: AudioLevels | null): void;
  /** The latest story sent, null before any. */
  getStory(): StoryState | null;
  /**
   * Hands every later value to the target, after the latest ones sent so
   * far. One target at a time; connecting another replaces it. Returns the
   * disconnect, which leaves a newer target alone.
   */
  connect(target: StoryTarget): () => void;
  /** Forgets the values and the target. */
  reset(): void;
};

function unit(value: number): number {
  return Number.isFinite(value) ? Math.min(Math.max(value, 0), 1) : 0;
}

function signedUnit(value: number): number {
  return Number.isFinite(value) ? Math.min(Math.max(value, -1), 1) : 0;
}

function cleanLevels(levels: AudioLevels | null): AudioLevels | null {
  if (levels === null) return null;
  return [unit(levels[0]), unit(levels[1]), unit(levels[2])];
}

function isFinitePoint({ x, y }: Point): boolean {
  return Number.isFinite(x) && Number.isFinite(y);
}

// A card may sit partly off the screen, so its corners keep any finite
// value; none left means no card.
function cleanCards(
  cards: readonly PassCard[] | null,
): readonly PassCard[] | null {
  if (cards === null) return null;
  const kept = cards.filter((card) => card.corners.every(isFinitePoint));
  return kept.length > 0 ? kept : null;
}

function isFiniteStage({ x, y, halfWidth, halfHeight }: Stage): boolean {
  return [x, y, halfWidth, halfHeight].every(Number.isFinite);
}

// A re-form keeps what it can place; the engine cleans the rest (sizes,
// lengths, the font) itself. Undefined: nothing to land in, so no move.
function cleanMove(move: CarryMove | null): CarryMove | null | undefined {
  if (move === null || move.type !== "reform") return move;
  const lines = move.title.lines.filter((line) => isFiniteStage(line.stage));
  if (lines.length === 0) return undefined;
  const { picture } = move;
  return {
    type: "reform",
    title: { lines, font: move.title.font },
    picture: picture !== null && isFiniteStage(picture) ? picture : null,
  };
}

// A trace with a whole constellation index and finite counts, its partial
// line clamped to 0 to 1; null for anything else.
function cleanTrace(trace: SkyView["trace"]): SkyView["trace"] {
  if (trace === null) return null;
  const { constellation, done, partial, flash } = trace;
  if (!Number.isInteger(constellation) || constellation < 0) return null;
  if (!Number.isFinite(done) || !Number.isFinite(flash)) return null;
  return {
    constellation,
    done: Math.max(0, Math.floor(done)),
    partial: unit(partial),
    flash: Math.max(0, flash),
  };
}

// A sky view with a moment, turn and tilt that are numbers, its reveals
// clamped to 0 to 1; null for anything else.
function cleanSky(view: SkyView | null): SkyView | null {
  if (view === null) return null;
  if (![view.at, view.turn, view.tilt].every(Number.isFinite)) return null;
  return {
    at: view.at,
    turn: view.turn,
    tilt: view.tilt,
    horizon:
      view.horizon !== null && Number.isFinite(view.horizon)
        ? view.horizon
        : null,
    reveal: view.reveal.map(unit),
    trace: cleanTrace(view.trace),
  };
}

// The page's scroll and pointer code and the engine session start at
// different times and never import each other. This plain object sits
// between them and keeps only the latest values, the way the engine itself
// keeps them.
export function createStoryBridge(): StoryBridge {
  let story: StoryState | null = null;
  let stages: Stages | null = null;
  // Undefined until the page sends cards; null once it says there are none.
  let passes: readonly PassCard[] | null | undefined;
  // Undefined until the page sends a sky; null once it says it is away.
  let sky: SkyView | null | undefined;
  let pointer: PointerState | null = null;
  // Undefined until the page sends one; null is a sent default.
  let veil: number | null | undefined;
  // Null is also the engine's own default, so only levels are replayed.
  let audio: AudioLevels | null = null;
  let target: StoryTarget | null = null;
  const eggListeners = new Set<(egg: EggId) => void>();

  return {
    setStory(chapter, progress) {
      story = { chapter, progress: unit(progress) };
      target?.setStory(story.chapter, story.progress);
    },

    setStage(next) {
      stages = next;
      target?.setStage(next);
    },

    setPasses(next) {
      passes = cleanCards(next);
      target?.setPasses(passes);
    },

    setSky(next) {
      sky = cleanSky(next);
      target?.setSky(sky);
    },

    setPointer(x, y, active) {
      pointer = { x: signedUnit(x), y: signedUnit(y), active };
      target?.setPointer(pointer.x, pointer.y, pointer.active);
    },

    setVeil(next) {
      veil = next === null ? null : unit(next);
      target?.setVeil(veil);
    },

    playEgg(egg) {
      if (!EGGS.includes(egg) || target === null) return;
      target.playEgg(egg);
      for (const listener of [...eggListeners]) listener(egg);
    },

    onEgg(listener) {
      eggListeners.add(listener);
      return () => {
        eggListeners.delete(listener);
      };
    },

    ripple() {
      target?.ripple();
    },

    carry(move) {
      const clean = cleanMove(move);
      if (clean !== undefined) target?.carry(clean);
    },

    setAudio(next) {
      audio = cleanLevels(next);
      target?.setAudio(audio);
    },

    getStory: () => story,

    connect(next) {
      target = next;
      // The stage first, so the first story already seats the field in it.
      if (stages !== null) next.setStage(stages);
      if (passes !== undefined) next.setPasses(passes);
      if (sky !== undefined) next.setSky(sky);
      if (story !== null) next.setStory(story.chapter, story.progress);
      if (pointer !== null)
        next.setPointer(pointer.x, pointer.y, pointer.active);
      if (audio !== null) next.setAudio(audio);
      if (veil !== undefined) next.setVeil(veil);
      return () => {
        if (target === next) target = null;
      };
    },

    reset() {
      story = null;
      stages = null;
      passes = undefined;
      sky = undefined;
      pointer = null;
      veil = undefined;
      audio = null;
      target = null;
    },
  };
}

export const storyBridge = createStoryBridge();
