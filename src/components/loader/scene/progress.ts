// How far each step has gone into the hole, from the steps the cover reports.
// A finished step fills the disk and deepens the well over STEP_MS and sends
// one wave over the grid; the GPU test, the one step with a known length,
// fills its share as it grows. Nothing else moves them, so the scene never
// shows progress it does not know: the falling matter is scenery and keeps to
// the clock (draw.ts). The level, 0 to 4, is the sum of the shares.

import type { SceneProgress } from "./types";
import { clamp01, smooth } from "./math";

export const STEPS = 4;
/** A finished step's share, from where it stood to whole. */
export const STEP_MS = 650;
/** A finished step's wave, from the hole out until it has died away. */
export const WAVE_MS = 1300;
/** Steps that end this close together share one wave. */
export const WAVE_GAP_MS = 200;
/** The test's share is chased one report behind, over the gap between reports, within these bounds. */
export const STREAM_MIN_MS = 16;
export const STREAM_MAX_MS = 250;

interface Share {
  from: number;
  to: number;
  at: number;
  ms: number;
  finished: boolean;
}

export class ProgressTrack {
  private readonly shares: Share[] = [];
  private readonly waves: number[] = [];
  private lastTest = -1;

  constructor() {
    for (let k = 0; k < STEPS; k++) {
      this.shares.push({ from: 0, to: 0, at: 0, ms: 1, finished: false });
    }
  }

  /** Takes a report at now (ms on the scene's clock). Steps never go back. */
  update(progress: SceneProgress, now: number): void {
    const steps = progress.ready
      ? STEPS
      : Math.max(0, Math.min(STEPS, Math.floor(progress.done)));
    let ended = false;
    for (let k = 0; k < steps; k++) {
      const s = this.shares[k];
      if (!s || s.finished) continue;
      this.set(k, 1, now, STEP_MS, true);
      ended = true;
    }
    const last = this.waves.at(-1);
    if (ended && (last === undefined || now - last >= WAVE_GAP_MS)) {
      this.waves.push(now);
    }
    const s = this.shares[steps];
    if (progress.test === null || !s || s.finished) return;
    const share = clamp01(progress.test);
    if (share <= s.to) return;
    const gap = this.lastTest < 0 ? STREAM_MAX_MS : now - this.lastTest;
    this.lastTest = now;
    this.set(
      steps,
      share,
      now,
      Math.min(STREAM_MAX_MS, Math.max(STREAM_MIN_MS, gap)),
      false,
    );
  }

  /** Step k's share at now, 0 not begun, 1 all in the disk. */
  share(k: number, now: number): number {
    const s = this.shares[k];
    if (!s) return 0;
    const x = clamp01((now - s.at) / s.ms);
    return s.from + (s.to - s.from) * (s.finished ? smooth(0, 1, x) : x);
  }

  level(now: number): number {
    let sum = 0;
    for (let k = 0; k < STEPS; k++) sum += this.share(k, now);
    return sum;
  }

  /** The age of every wave still running at now, 0 to 1: at most one a step. */
  waveAges(now: number): number[] {
    return this.waves
      .map((at) => (now - at) / WAVE_MS)
      .filter((age) => age >= 0 && age < 1);
  }

  private set(
    k: number,
    to: number,
    now: number,
    ms: number,
    finished: boolean,
  ): void {
    const s = this.shares[k];
    if (!s) return;
    s.from = this.share(k, now);
    s.to = to;
    s.at = now;
    s.ms = ms;
    s.finished = finished;
  }
}
