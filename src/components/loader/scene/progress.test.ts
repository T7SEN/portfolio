import { describe, expect, test } from "vitest";

import {
  ProgressTrack,
  STEP_MS,
  STEPS,
  STREAM_MAX_MS,
  WAVE_GAP_MS,
  WAVE_MS,
} from "./progress";
import type { SceneProgress } from "./types";

const at = (
  done: number,
  test: number | null = null,
  ready = false,
): SceneProgress => ({
  done,
  test,
  ready,
});

const shares = (track: ProgressTrack, now: number): number[] =>
  Array.from({ length: STEPS }, (_, k) => track.share(k, now));

describe("the loader's progress", () => {
  test("REQ-LOAD-01 nothing moves before a step finishes", () => {
    const track = new ProgressTrack();
    track.update(at(0), 0);
    for (const now of [0, 500, 5000, 60_000]) expect(track.level(now)).toBe(0);
  });

  test("REQ-LOAD-01 each finished step goes into the disk over 0.65 s, then nothing moves until the next", () => {
    const track = new ProgressTrack();
    track.update(at(1), 1000);
    expect(shares(track, 1000)).toEqual([0, 0, 0, 0]);
    const mid = track.share(0, 1000 + STEP_MS / 2);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
    expect(shares(track, 1000 + STEP_MS)).toEqual([1, 0, 0, 0]);
    expect(track.level(1000 + STEP_MS)).toBe(1);
    expect(track.level(20_000)).toBe(1);

    track.update(at(1), 21_000);
    expect(track.level(30_000)).toBe(1);
    track.update(at(2), 30_000);
    expect(shares(track, 30_000 + STEP_MS)).toEqual([1, 1, 0, 0]);
  });

  test("REQ-LOAD-01 steps reported together each go in, and steps never go back", () => {
    const track = new ProgressTrack();
    track.update(at(3), 0);
    expect(shares(track, STEP_MS)).toEqual([1, 1, 1, 0]);
    track.update(at(1), STEP_MS);
    expect(track.level(STEP_MS * 3)).toBe(3);
  });

  test("REQ-LOAD-01 during the GPU test its step goes in steadily with the test's share", () => {
    const track = new ProgressTrack();
    track.update(at(2), 0);
    let last = 0;
    for (let i = 1; i <= 20; i++) {
      const now = STEP_MS + i * 100;
      track.update(at(2, i / 20), now);
      const f = track.share(2, now);
      expect(f).toBeGreaterThanOrEqual(last);
      // Never ahead of the share reported.
      expect(f).toBeLessThanOrEqual(i / 20);
      // Once reports come steadily, at most one report behind.
      if (i > 2) expect(f).toBeGreaterThanOrEqual((i - 1) / 20 - 1e-9);
      last = f;
    }
    expect(track.share(2, STEP_MS + 2000 + STREAM_MAX_MS)).toBeCloseTo(1, 9);
    expect(track.share(3, 10_000)).toBe(0);
  });

  test("REQ-LOAD-01 a share that goes back, or one with no test running, moves nothing", () => {
    const track = new ProgressTrack();
    track.update(at(2, 0.5), 0);
    expect(track.share(2, 1000)).toBeCloseTo(0.5, 9);
    track.update(at(2, 0.3), 1000);
    expect(track.share(2, 2000)).toBeCloseTo(0.5, 9);
    track.update(at(2, null), 2000);
    expect(track.share(2, 3000)).toBeCloseTo(0.5, 9);
  });

  test("REQ-LOAD-01 when the test finishes, its step goes on from the share it had reached", () => {
    const track = new ProgressTrack();
    track.update(at(2, 0.6), 0);
    const before = track.share(2, 1000);
    track.update(at(3), 1000);
    expect(track.share(2, 1000)).toBeCloseTo(before, 9);
    expect(track.share(2, 1000 + STEP_MS)).toBe(1);
  });

  test("REQ-LOAD-01 ready is a full disk and the deepest well", () => {
    const track = new ProgressTrack();
    track.update(at(1), 0);
    track.update(at(1, null, true), 100);
    expect(track.level(100 + STEP_MS)).toBe(4);
    expect(shares(track, 100 + STEP_MS)).toEqual([1, 1, 1, 1]);
  });

  test("REQ-LOAD-01 a wave runs only for a step that has finished, one each, and dies away", () => {
    const track = new ProgressTrack();
    track.update(at(0), 0);
    expect(track.waveAges(0)).toEqual([]);
    track.update(at(1), 1000);
    expect(track.waveAges(1000)).toEqual([0]);
    expect(track.waveAges(1000 + WAVE_MS / 2)).toEqual([0.5]);
    // The same step told again, and the test's share as it grows, send none.
    track.update(at(1), 1100);
    track.update(at(1, 0.4), 1200);
    track.update(at(1, 0.8), 1300);
    expect(track.waveAges(1300)).toHaveLength(1);
    expect(track.waveAges(1000 + WAVE_MS)).toEqual([]);
    // The time limit lifts the cover with a step unfinished: no wave.
    track.update(at(1, null, false), 9000);
    expect(track.waveAges(9000)).toEqual([]);
  });

  test("REQ-LOAD-01 steps that end together share one wave; one that ends while another's runs sends its own beside it", () => {
    const track = new ProgressTrack();
    track.update(at(2), 0);
    track.update(at(3), WAVE_GAP_MS - 1);
    expect(track.waveAges(WAVE_GAP_MS)).toHaveLength(1);
    track.update(at(3, null, true), 600);
    expect(track.waveAges(600)).toEqual([600 / WAVE_MS, 0]);
  });
});
