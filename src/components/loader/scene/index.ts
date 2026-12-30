// The loader's scene: a black hole on its own 2D canvas, drawn every
// animation frame (which the browser pauses in a hidden tab). It paints the
// void from its first frame, so the page under the cover never shows until
// the exit opens the hole onto it.

import { ENTRANCE_MS } from "../loader-config";

import { Painter } from "./draw";
import { EXIT_MS, exitFrame, type ExitFrame } from "./exit";
import { clamp01, farthestCorner } from "./math";
import { ProgressTrack } from "./progress";
import type { LoaderScene, SceneOptions, SceneProgress } from "./types";
import { buildWorld, sceneLayout } from "./world";

/**
 * The most the scene's clock moves in one frame. The engine's start holds the
 * page for up to a second and more on a slow machine; a clock that ran on
 * through that would have everything jump, and one paused in a hidden tab
 * would come back somewhere else.
 */
export const MAX_FRAME_MS = 34;

/**
 * In the exit the clock also keeps up with at least this share of real time.
 * A device that draws every frame slowly would else stretch the 1 s exit to
 * three or more and keep the visitor waiting on it; so it takes twice as
 * long at most.
 */
const EXIT_PACE = 0.5;

interface Leaving {
  /** ms on the scene's clock, set by the first frame after the call. */
  start: number;
  done: () => void;
  promise: Promise<void>;
}

const IDLE: LoaderScene = {
  enter() {},
  setProgress() {},
  setEffort() {},
  exit: () => Promise.resolve(),
  resize() {},
  dispose() {},
};

export const createLoaderScene = (
  canvas: HTMLCanvasElement | OffscreenCanvas,
  options: SceneOptions,
): LoaderScene => {
  // Without a 2D context the cover keeps its own background; this scene never
  // draws a first frame, so the session lifts the cover with the fade.
  let ctx = canvas.getContext("2d") as CanvasRenderingContext2D | null;
  if (!ctx) return IDLE;
  let target: typeof canvas | null = canvas;
  let painter: Painter | null = new Painter(buildWorld(options.phone));
  let layout = sceneLayout(options.width, options.height, options.phone);
  let ratio = options.pixelRatio;
  let onFirstFrame = options.onFirstFrame;
  let isCold = options.warm === true;
  const track = new ProgressTrack();
  let report: SceneProgress | null = null;
  let light = false;
  let last = -1;
  /** The scene's own clock, which does not jump (MAX_FRAME_MS, EXIT_PACE). */
  let now = 0;
  let entering = false;
  let enteredAt = -1;
  let leaving: Leaving | null = null;
  let raf = 0;

  const size = (): void => {
    if (!target) return;
    target.width = Math.max(1, Math.round(layout.width * ratio));
    target.height = Math.max(1, Math.round(layout.height * ratio));
  };

  /** Draws the frame at now; true once the exit has uncovered the whole page. */
  const paint = (): boolean => {
    if (!ctx || !painter) return true;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    let exit: ExitFrame | null = null;
    if (leaving && leaving.start >= 0) {
      const { cx, cy, hole, width, height } = layout;
      const l = (now - leaving.start) / EXIT_MS;
      if (l >= 1) {
        ctx.clearRect(0, 0, width, height);
        return true;
      }
      exit = exitFrame(l, farthestCorner(cx, cy, width, height), hole);
    }
    painter.draw(ctx, layout, {
      time: now,
      enter: enteredAt < 0 ? 0 : clamp01((now - enteredAt) / ENTRANCE_MS),
      level: track.level(now),
      waves: track.waveAges(now),
      light,
      exit,
    });
    return false;
  };

  const tick = (stamp: number): void => {
    raf = 0;
    if (!painter) return;
    if (last >= 0) {
      const passed = Math.max(0, stamp - last);
      const pace = leaving && leaving.start >= 0 ? EXIT_PACE : 0;
      now += Math.max(Math.min(MAX_FRAME_MS, passed), passed * pace);
    }
    last = stamp;
    if (report) {
      track.update(report, now);
      report = null;
    }
    if (entering && enteredAt < 0) enteredAt = now;
    if (leaving && leaving.start < 0) leaving.start = now;
    if (isCold && ctx) {
      isCold = false;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      painter.warm(ctx, layout);
    }
    const over = paint();
    if (onFirstFrame) {
      const first = onFirstFrame;
      onFirstFrame = undefined;
      first();
    }
    if (over && leaving) {
      leaving.done();
      return;
    }
    raf = requestAnimationFrame(tick);
  };

  size();
  raf = requestAnimationFrame(tick);

  return {
    enter() {
      entering = true;
    },
    setProgress(progress) {
      if (painter) report = { ...progress };
    },
    setEffort(effort) {
      light = effort === "light";
    },
    exit() {
      if (!painter) return Promise.resolve();
      if (leaving) return leaving.promise;
      let done = (): void => {};
      const promise = new Promise<void>((resolve) => {
        done = resolve;
      });
      leaving = { start: -1, done, promise };
      return promise;
    },
    resize(width, height, pixelRatio, phone) {
      if (!painter) return;
      // The hole, the label's patch and the spacing follow; the matter and
      // the grid's points stay as they were built.
      layout = sceneLayout(width, height, phone);
      ratio = pixelRatio;
      size();
      // Setting the size clears the canvas, so draw again now rather than show the page for a frame.
      if (last >= 0) paint();
    },
    dispose() {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      const out = leaving;
      leaving = null;
      painter = null;
      ctx = null;
      target = null;
      report = null;
      onFirstFrame = undefined;
      out?.done();
    },
  };
};
