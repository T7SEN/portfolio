import { MARK_FORM_MS } from "@/engine/story";

// When the T7 mark stands whole in the making-of's frame (REQ-ENG-09, D-259).
// The field forms it there only while most of the frame is on the screen
// (story-passes.ts, FRAME_SHARE), and takes a moment to gather. A strip the
// field draws shows the particles going in. One that keeps a picture beside
// live strips (tier 2's velocity) shows the field as well, and its picture
// comes in only once the mark it is a picture of has formed, and is gone
// before the field lets it go. An easter egg takes every particle out of the
// mark (REQ-NAV-05), so the picture is away for as long as it plays.
//
// The engine reports nothing about its shapes, so the page keeps the same
// clock it does: the page's animation frames are the ones the field steps
// on, and each counts for no more than the field's own longest step. On a
// device that draws slowly the picture therefore waits as much longer as the
// mark takes to form.

/** On the viewer: the mark has formed, or is about to be let go. */
export const DRAWN_ATTRIBUTE = "data-drawn";
export const DRAWN_IN = "in";
export const DRAWN_OUT = "out";

/** The field's own longest step (runtime/index.ts, MAX_STEP_SECONDS), ms. */
const MAX_STEP_MS = 1000 / 30;

/**
 * How long a picture beside live strips takes to go, ms: the field keeps the
 * mark until it has (pass-strip.tsx has the same fade).
 */
export const PICTURE_AWAY_MS = 150;

export type MarkHold = {
  /**
   * Whether the field may form the mark now, and whether a picture stands
   * beside the live strips. With one, the answer, isHeld, stays true for
   * PICTURE_AWAY_MS after a mark that had formed may no longer; with none
   * the mark is let go at once.
   */
  update(may: boolean, hasPicture: boolean): void;
  /** The mark is asked for: the field gets the frame as its stage. */
  isHeld(): boolean;
  /**
   * The particles are wanted elsewhere for this long, in ms of the field's
   * own time: the mark is let go, and asked for again only
   * once it has passed. Called while it runs, it starts it again.
   */
  interrupt(ms: number): void;
  /** Lets go at once, with no fade: the live passes are gone already. */
  drop(): void;
  /** Drops it for good, an interruption still running with it. */
  stop(): void;
};

export type MarkHoldOptions = {
  /** Puts the state on the viewer; null takes it off. */
  mark: (state: typeof DRAWN_IN | typeof DRAWN_OUT | null) => void;
  /**
   * Called when the hold ends by itself, so the field lets the mark go, and
   * when an interruption is over, so the page asks for the mark again.
   */
  onRelease: () => void;
  /** Replaced by fakes in unit tests. */
  frame?: (run: (time: number) => void) => number;
  cancelFrame?: (id: number) => void;
};

export function createMarkHold({
  mark,
  onRelease,
  frame = (run) => requestAnimationFrame(run),
  cancelFrame = (id) => cancelAnimationFrame(id),
}: MarkHoldOptions): MarkHold {
  let phase: "away" | "forming" | "formed" | "leaving" = "away";
  let pending = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let busyFrame = 0;
  let waits = false;

  /**
   * Calls back once ms of the field's own time have passed, a long frame
   * counting for the field's longest step. Each frame asked for goes to keep.
   */
  function count(ms: number, keep: (id: number) => void, done: () => void) {
    let last: number | null = null;
    let passed = 0;
    const tick = (time: number) => {
      if (last !== null) {
        passed += Math.min(Math.max(time - last, 0), MAX_STEP_MS);
      }
      last = time;
      if (passed < ms) return keep(frame(tick));
      keep(0);
      done();
    };
    keep(frame(tick));
  }

  function rest() {
    if (pending !== 0) cancelFrame(pending);
    pending = 0;
    if (timer !== null) clearTimeout(timer);
    timer = null;
  }

  function form() {
    phase = "forming";
    count(
      MARK_FORM_MS,
      (id) => {
        pending = id;
      },
      () => {
        phase = "formed";
        mark(DRAWN_IN);
      },
    );
  }

  function drop() {
    if (phase === "away") return;
    rest();
    phase = "away";
    mark(null);
  }

  function update(may: boolean, hasPicture: boolean) {
    waits = hasPicture;
    if (may && busyFrame === 0) {
      if (phase === "away") form();
      if (phase === "leaving") {
        // The field never let go, so the mark is still whole.
        rest();
        phase = "formed";
        mark(DRAWN_IN);
      }
      return;
    }
    if (phase === "forming" || (phase === "formed" && !waits)) drop();
    if (phase === "formed") {
      phase = "leaving";
      mark(DRAWN_OUT);
      timer = setTimeout(() => {
        drop();
        onRelease();
      }, PICTURE_AWAY_MS);
    }
  }

  function endInterruption() {
    if (busyFrame !== 0) cancelFrame(busyFrame);
    busyFrame = 0;
  }

  return {
    update,
    isHeld: () => phase !== "away",
    interrupt(ms) {
      endInterruption();
      count(
        ms,
        (id) => {
          busyFrame = id;
        },
        onRelease,
      );
      const wasHeld = phase !== "away";
      update(false, waits);
      if (wasHeld && phase === "away") onRelease();
    },
    drop,
    stop() {
      endInterruption();
      drop();
    },
  };
}
