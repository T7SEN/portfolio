// Adaptive resolution (REQ-PERF-06): the drawing buffer's pixel ratio follows
// the frame times, and goes back up where lowering it gained nothing.
// This file holds the rule alone, with no three.js, so it is unit tested
// without a GPU.

export const MIN_PIXEL_RATIO = 0.75;
export const MAX_PIXEL_RATIO = 2;

// Every change reallocates the canvas buffer and the renderer's own targets,
// so the ratio moves through a few fixed steps and never slides.
const STEPS: readonly number[] = [
  MIN_PIXEL_RATIO,
  1,
  1.25,
  1.5,
  MAX_PIXEL_RATIO,
];

// Below 45 fps the ratio drops; at 55 fps or better it may rise. Frame times
// between the two change nothing, which keeps a field near the line from
// flipping back and forth.
export const SLOW_FRAME_MS = 1000 / 45;
export const FAST_FRAME_MS = 1000 / 55;

// How long a ratio is held before the next change. Dropping protects the
// frame rate, so it is quick; sharpening can wait.
export const LOWER_AFTER_MS = 750;
export const RAISE_AFTER_MS = 4000;

// A screen or a browser that holds frames back, such as a phone saving power
// at 30 fps, reads as slow at every ratio. A ratio counts as fast as the
// quickest one when its frames took at most this many times as long.
export const SAME_FRAME = 1.1;
// The ratio gone back to is held until frames take more than this many times
// as long as the quickest ones did.
export const WORSE_FRAME = 1.15;

/** How many frame times each sample's median looks back over. */
export const FRAME_WINDOW = 90;
/** How many of them tell what the frames take now. */
export const RECENT_FRAMES = 15;
/** How often the runtime takes a sample, in ms. */
export const ADAPT_EVERY_MS = 250;

/** What the frames took at one ratio, before it was lowered. */
interface Reading {
  pixelRatio: number;
  frameMs: number;
}

export interface Resolution {
  pixelRatio: number;
  /**
   * The lowest ratio that turned out too slow right after a rise. Rises stop
   * below it. Infinity until a rise has failed.
   */
  failedAt: number;
  /** Time spent at this ratio, in ms. */
  heldMs: number;
  /** The last change was a rise that has not lasted RAISE_AFTER_MS yet. */
  onTrial: boolean;
  /** The ratios lowered since frames turned slow, sharpest first. */
  tried: readonly Reading[];
  /**
   * The frame time that lowering did not change, once the ratio has gone
   * back up for it; null otherwise.
   */
  acceptedMs: number | null;
  /**
   * The way down has been judged. That is done once, until frames are fast
   * again or clearly quicker than acceptedMs, so a device that keeps getting
   * slower is not sent up and down for the whole visit.
   */
  compared: boolean;
  /**
   * How long the lowest ratio is held before a sharper one is tried again,
   * where the way down came after a judgement. A slow spell under a cap ends
   * there with nothing gained and no fast frame to say so. The wait doubles
   * with each try, so load that keeps coming and going changes the ratio
   * ever less often.
   */
  retryAfterMs: number;
}

export interface FrameSample {
  /**
   * Median time between drawn frames, in ms, over the last FRAME_WINDOW
   * frames at this ratio.
   */
  medianFrameMs: number;
  /**
   * The same over the last RECENT_FRAMES. When frames turn slow, the ratio
   * is lowered on a median still half made of fast ones, which would make
   * this ratio look quicker than it is.
   */
  recentFrameMs: number;
  /** Time covered by this sample, in ms. */
  elapsedMs: number;
  devicePixelRatio: number;
}

/**
 * The ratios open to a device, lowest first. The top one is the device's own
 * ratio, capped at MAX_PIXEL_RATIO.
 */
export function pixelRatioSteps(devicePixelRatio: number): number[] {
  const deviceRatio =
    Number.isFinite(devicePixelRatio) && devicePixelRatio > 0
      ? devicePixelRatio
      : 1;
  const cap = Math.min(deviceRatio, MAX_PIXEL_RATIO);

  // A zoomed-out page reports less than the floor. More pixels than the
  // device shows would be wasted, so the device's ratio is the only step.
  if (cap <= MIN_PIXEL_RATIO) return [cap];

  return [...STEPS.filter((step) => step < cap), cap];
}

/** The field starts at its sharpest and gives ground only when frames slow. */
export function startResolution(devicePixelRatio: number): Resolution {
  const steps = pixelRatioSteps(devicePixelRatio);

  return {
    pixelRatio: steps[steps.length - 1] ?? 1,
    failedAt: Number.POSITIVE_INFINITY,
    heldMs: 0,
    onTrial: false,
    tried: [],
    acceptedMs: null,
    compared: false,
    retryAfterMs: RAISE_AFTER_MS,
  };
}

/**
 * The resolution after one more sample of frame times. A pure function: the
 * runtime keeps the state and applies the ratio.
 */
export function nextResolution(
  state: Resolution,
  { medianFrameMs, recentFrameMs, elapsedMs, devicePixelRatio }: FrameSample,
): Resolution {
  const steps = pixelRatioSteps(devicePixelRatio);
  const index = Math.max(
    0,
    steps.findLastIndex((step) => step <= state.pixelRatio),
  );
  const current = steps[index] ?? state.pixelRatio;

  // The device's ratio changed under the field: a zoom, or another screen.
  if (current !== state.pixelRatio) {
    return { ...state, pixelRatio: current, heldMs: 0, onTrial: false };
  }

  const heldMs = state.heldMs + Math.max(0, elapsedMs);
  const held: Resolution = {
    ...state,
    heldMs,
    onTrial: state.onTrial && heldMs < RAISE_AFTER_MS,
  };
  const lower = steps[index - 1];
  const higher = steps[index + 1];

  if (!(medianFrameMs > SLOW_FRAME_MS)) {
    const isFast = medianFrameMs < FAST_FRAME_MS;
    const steady: Resolution = {
      ...held,
      tried: [],
      acceptedMs: null,
      compared: state.compared && !isFast,
    };
    const canRise =
      isFast &&
      heldMs >= RAISE_AFTER_MS &&
      higher !== undefined &&
      higher < state.failedAt;
    return canRise
      ? { ...steady, pixelRatio: higher, heldMs: 0, onTrial: true }
      : steady;
  }

  if (heldMs < LOWER_AFTER_MS) return held;

  // Slow, but lowering gained nothing.
  const { acceptedMs } = state;
  if (acceptedMs !== null) {
    if (
      held.onTrial &&
      lower !== undefined &&
      medianFrameMs > acceptedMs * SAME_FRAME
    ) {
      return {
        ...held,
        pixelRatio: lower,
        failedAt: Math.min(state.failedAt, state.pixelRatio),
        heldMs: 0,
        onTrial: false,
      };
    }
    // The first seconds are not judged, so one hitch does not cost the ratio.
    if (heldMs < RAISE_AFTER_MS) return held;
    if (
      medianFrameMs <= acceptedMs * WORSE_FRAME &&
      medianFrameMs * SAME_FRAME >= acceptedMs
    ) {
      // The next ratio up is tried as it is when frames are fast: the frames
      // that ruled it out on the way down may have been slow for another
      // reason, such as the field's own start.
      return higher !== undefined && higher < state.failedAt
        ? { ...held, pixelRatio: higher, heldMs: 0, onTrial: true }
        : held;
    }
  }

  if (lower !== undefined) {
    return {
      pixelRatio: lower,
      // A ratio that fails straight after a rise is not tried again, so a
      // display that hides its spare time (60 Hz) cannot make the field
      // swing between two ratios for the whole visit.
      failedAt: state.onTrial
        ? Math.min(state.failedAt, state.pixelRatio)
        : state.failedAt,
      heldMs: 0,
      onTrial: false,
      tried: [
        ...state.tried,
        { pixelRatio: state.pixelRatio, frameMs: recentFrameMs },
      ],
      acceptedMs: null,
      // Frames now quicker than the ones accepted mean those were slow for
      // another reason, such as a page still loading: compare afresh.
      compared:
        state.compared && !(acceptedMs !== null && medianFrameMs < acceptedMs),
      retryAfterMs: state.retryAfterMs,
    };
  }
  if (state.compared) {
    const sharpest = state.tried.find(
      ({ pixelRatio }) => pixelRatio < state.failedAt,
    );
    if (sharpest === undefined || heldMs < state.retryAfterMs) return held;
    // On trial, so a ratio that is slower than this one is given up at once
    // and never tried again.
    return {
      ...held,
      pixelRatio: Math.min(
        sharpest.pixelRatio,
        steps[steps.length - 1] ?? current,
      ),
      heldMs: 0,
      onTrial: true,
      tried: [],
      acceptedMs: medianFrameMs,
      retryAfterMs: state.retryAfterMs * 2,
    };
  }

  // The lowest ratio is still slow, so the whole way down is judged at once.
  // One step proves nothing: a 60 Hz screen shows 33.3 ms for work of 20 ms
  // and of 30 ms alike.
  const quickestMs = Math.min(
    medianFrameMs,
    ...state.tried.map(({ frameMs }) => frameMs),
  );
  const same = state.tried.find(
    ({ pixelRatio, frameMs }) =>
      frameMs <= quickestMs * SAME_FRAME && pixelRatio < state.failedAt,
  );
  if (same === undefined) return { ...held, tried: [], compared: true };
  return {
    ...held,
    // Never above the device's own, which may have dropped on the way.
    pixelRatio: Math.min(same.pixelRatio, steps[steps.length - 1] ?? current),
    heldMs: 0,
    onTrial: false,
    tried: [],
    acceptedMs: quickestMs,
    compared: true,
  };
}
