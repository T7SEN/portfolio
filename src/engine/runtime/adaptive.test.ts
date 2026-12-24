import { describe, expect, it } from "vitest";

import { median } from "../tier/probe";
import {
  ADAPT_EVERY_MS,
  FAST_FRAME_MS,
  FRAME_WINDOW,
  LOWER_AFTER_MS,
  MAX_PIXEL_RATIO,
  MIN_PIXEL_RATIO,
  RAISE_AFTER_MS,
  RECENT_FRAMES,
  SLOW_FRAME_MS,
  nextResolution,
  pixelRatioSteps,
  startResolution,
} from "./adaptive";
import type { Resolution } from "./adaptive";

const SLOW = SLOW_FRAME_MS + 5;
const FAST = FAST_FRAME_MS - 5;
const BETWEEN = (SLOW_FRAME_MS + FAST_FRAME_MS) / 2;

function held(pixelRatio: number, heldMs = 0): Resolution {
  return { ...startResolution(pixelRatio), pixelRatio, heldMs };
}

/** Feeds the same frame time in 250 ms samples and lists each ratio change. */
function run(
  start: Resolution,
  medianFrameMs: number,
  totalMs: number,
  devicePixelRatio: number,
) {
  let state = start;
  const changes: number[] = [];
  for (let elapsed = 0; elapsed < totalMs; elapsed += 250) {
    const next = nextResolution(state, {
      medianFrameMs,
      recentFrameMs: medianFrameMs,
      elapsedMs: 250,
      devicePixelRatio,
    });
    if (next.pixelRatio !== state.pixelRatio) changes.push(next.pixelRatio);
    state = next;
  }
  return { state, changes };
}

describe("pixelRatioSteps", () => {
  it("REQ-PERF-06 caps the steps at the device's ratio and at 2", () => {
    expect(pixelRatioSteps(1)).toEqual([0.75, 1]);
    expect(pixelRatioSteps(2)).toEqual([0.75, 1, 1.25, 1.5, 2]);
    expect(pixelRatioSteps(3)).toEqual([0.75, 1, 1.25, 1.5, 2]);
    expect(pixelRatioSteps(1.1)).toEqual([0.75, 1, 1.1]);
  });

  it("REQ-PERF-06 never draws more pixels than a zoomed-out device shows", () => {
    expect(pixelRatioSteps(0.5)).toEqual([0.5]);
    expect(pixelRatioSteps(MIN_PIXEL_RATIO)).toEqual([MIN_PIXEL_RATIO]);
  });

  it("REQ-PERF-06 reads a missing or broken device ratio as 1", () => {
    expect(pixelRatioSteps(Number.NaN)).toEqual([0.75, 1]);
    expect(pixelRatioSteps(0)).toEqual([0.75, 1]);
    expect(pixelRatioSteps(-2)).toEqual([0.75, 1]);
  });
});

describe("startResolution", () => {
  it("REQ-PERF-06 starts at the device's ratio, capped at 2", () => {
    expect(startResolution(1).pixelRatio).toBe(1);
    expect(startResolution(1.5).pixelRatio).toBe(1.5);
    expect(startResolution(3).pixelRatio).toBe(MAX_PIXEL_RATIO);
    expect(startResolution(3)).toMatchObject({ heldMs: 0, onTrial: false });
  });
});

describe("nextResolution", () => {
  it("REQ-PERF-06 lowers the ratio one step when frames stay slow", () => {
    const next = nextResolution(held(2, LOWER_AFTER_MS), {
      medianFrameMs: SLOW,
      recentFrameMs: SLOW,
      elapsedMs: 0,
      devicePixelRatio: 2,
    });

    expect(next).toMatchObject({ pixelRatio: 1.5, heldMs: 0, onTrial: false });
  });

  it("REQ-PERF-06 holds a ratio for the cool-down before lowering it", () => {
    const next = nextResolution(held(2), {
      medianFrameMs: SLOW,
      recentFrameMs: SLOW,
      elapsedMs: LOWER_AFTER_MS - 1,
      devicePixelRatio: 2,
    });

    expect(next.pixelRatio).toBe(2);
    expect(next.heldMs).toBe(LOWER_AFTER_MS - 1);
  });

  it("REQ-PERF-06 never changes the ratio on consecutive frames", () => {
    let state = held(2, LOWER_AFTER_MS);
    const ratios: number[] = [];
    for (let frame = 0; frame < 10; frame += 1) {
      state = nextResolution(state, {
        medianFrameMs: SLOW,
        recentFrameMs: SLOW,
        elapsedMs: 16,
        devicePixelRatio: 2,
      });
      ratios.push(state.pixelRatio);
    }

    expect(ratios).toEqual(Array.from({ length: 10 }, () => 1.5));
  });

  it("REQ-PERF-06 steps down to the floor and stops there while each step gains", () => {
    const { changes, end } = play((ratio) => 15 + 20 * ratio, 60);

    expect(changes.map(({ to }) => to)).toEqual([
      1.5,
      1.25,
      1,
      MIN_PIXEL_RATIO,
    ]);
    expect(end).toBe(MIN_PIXEL_RATIO);
  });

  it("REQ-PERF-06 raises the ratio one step after a long run of fast frames", () => {
    const early = nextResolution(held(1), {
      medianFrameMs: FAST,
      recentFrameMs: FAST,
      elapsedMs: RAISE_AFTER_MS - 1,
      devicePixelRatio: 2,
    });
    const late = nextResolution(early, {
      medianFrameMs: FAST,
      recentFrameMs: FAST,
      elapsedMs: 1,
      devicePixelRatio: 2,
    });

    expect(early.pixelRatio).toBe(1);
    expect(late).toMatchObject({ pixelRatio: 1.25, heldMs: 0, onTrial: true });
  });

  it("REQ-PERF-06 never raises the ratio above the device's own", () => {
    const { state, changes } = run(held(1), FAST, 20_000, 1);

    expect(changes).toEqual([]);
    expect(state.pixelRatio).toBe(1);
  });

  it("REQ-PERF-06 leaves the ratio alone between the two thresholds", () => {
    const { state, changes } = run(held(1.25), BETWEEN, 20_000, 2);

    expect(changes).toEqual([]);
    expect(state.pixelRatio).toBe(1.25);
  });

  it("REQ-PERF-06 does not try again a ratio that failed straight after a rise", () => {
    const raised = nextResolution(held(1.5, RAISE_AFTER_MS), {
      medianFrameMs: FAST,
      recentFrameMs: FAST,
      elapsedMs: 0,
      devicePixelRatio: 2,
    });
    const failed = nextResolution(raised, {
      medianFrameMs: SLOW,
      recentFrameMs: SLOW,
      elapsedMs: LOWER_AFTER_MS,
      devicePixelRatio: 2,
    });
    const after = run(failed, FAST, 30_000, 2);

    expect(raised.pixelRatio).toBe(2);
    expect(failed).toMatchObject({ pixelRatio: 1.5, failedAt: 2 });
    expect(after.changes).toEqual([]);
  });

  it("REQ-PERF-06 returns to a ratio that had held before a slow spell", () => {
    const settled = run(held(1.5), BETWEEN, RAISE_AFTER_MS, 2).state;
    const lowered = run(settled, SLOW, LOWER_AFTER_MS, 2).state;
    const recovered = run(lowered, FAST, RAISE_AFTER_MS, 2).state;

    expect(lowered).toMatchObject({
      pixelRatio: 1.25,
      failedAt: Number.POSITIVE_INFINITY,
    });
    expect(recovered.pixelRatio).toBe(1.5);
  });

  it("REQ-PERF-06 ends a rise's trial once it has lasted", () => {
    const raised = nextResolution(held(1, RAISE_AFTER_MS), {
      medianFrameMs: FAST,
      recentFrameMs: FAST,
      elapsedMs: 0,
      devicePixelRatio: 2,
    });
    const lasted = nextResolution(raised, {
      medianFrameMs: BETWEEN,
      recentFrameMs: BETWEEN,
      elapsedMs: RAISE_AFTER_MS,
      devicePixelRatio: 2,
    });

    expect(raised.onTrial).toBe(true);
    expect(lasted).toMatchObject({ pixelRatio: 1.25, onTrial: false });
  });

  it("REQ-PERF-06 follows the device when its ratio drops", () => {
    const next = nextResolution(held(2, 500), {
      medianFrameMs: FAST,
      recentFrameMs: FAST,
      elapsedMs: 250,
      devicePixelRatio: 1,
    });

    expect(next).toMatchObject({ pixelRatio: 1, heldMs: 0, onTrial: false });
  });

  it("REQ-PERF-06 changes nothing when there is no frame time to judge", () => {
    const next = nextResolution(held(1.5, 10_000), {
      medianFrameMs: Number.NaN,
      recentFrameMs: Number.NaN,
      elapsedMs: 250,
      devicePixelRatio: 2,
    });

    expect(next.pixelRatio).toBe(1.5);
  });
});

/** A phone's screen: a device ratio of 3, so the field starts at 2. */
const PHONE = 3;
const HZ_60 = 1000 / 60;

type FrameTime = (pixelRatio: number, seconds: number) => number;

/**
 * Frames as the runtime feeds them (runtime/index.ts, adapt): the median of
 * the last frames at this ratio, sampled now and then, forgotten on a change.
 */
function play(
  frameTime: FrameTime,
  seconds: number,
  from = { state: startResolution(PHONE), times: [] as number[] },
) {
  let { state, times } = from;
  const changes: Array<{ at: number; to: number; onTrial: boolean }> = [];
  let sinceMs = 0;
  let frames = 0;
  let at = 0;
  while (at < seconds) {
    const frameMs = frameTime(state.pixelRatio, at);
    at += frameMs / 1000;
    frames += 1;
    times = [...times.slice(1 - FRAME_WINDOW), frameMs];
    sinceMs += frameMs;
    if (sinceMs < ADAPT_EVERY_MS) continue;
    const next = nextResolution(state, {
      medianFrameMs: median(times),
      recentFrameMs: median(times.slice(-RECENT_FRAMES)),
      elapsedMs: sinceMs,
      devicePixelRatio: PHONE,
    });
    sinceMs = 0;
    if (next.pixelRatio !== state.pixelRatio) {
      times = [];
      changes.push({ at, to: next.pixelRatio, onTrial: next.onTrial });
    }
    state = next;
  }
  // The way back up, apart from the usual try of the next ratio.
  const returns = changes.filter(
    ({ to, onTrial }, index) =>
      !onTrial && to > (changes[index - 1]?.to ?? MAX_PIXEL_RATIO),
  );
  return {
    state,
    times,
    changes,
    returns,
    end: state.pixelRatio,
    fps: frames / at,
  };
}

/** Work of this length as a screen shows it: whole refreshes. */
const onScreen = (workMs: number, refreshMs = HZ_60) =>
  Math.max(1, Math.ceil(workMs / refreshMs - 1e-6)) * refreshMs;

describe("a screen or a browser that holds frames back", () => {
  it.each([HZ_60, 20.8])(
    "REQ-PERF-06 steady frames of %f ms never change the ratio",
    (frameMs) => {
      expect(play(() => frameMs, 60).changes).toEqual([]);
    },
  );

  it.each([25, 33.3, 41.7])(
    "REQ-PERF-06 a cap at %f ms ends at the sharpest ratio within five seconds and stays there",
    (frameMs) => {
      const { changes, end } = play(() => frameMs, 300);

      expect(end).toBe(MAX_PIXEL_RATIO);
      expect(changes.map(({ to }) => to)).toEqual([1.5, 1.25, 1, 0.75, 2]);
      expect(changes.at(-1)?.at).toBeLessThan(5);
    },
  );

  it("REQ-PERF-06 a capped desktop with one step to give goes down and back once", () => {
    const { changes, state } = run(startResolution(1), 33.3, 60_000, 1);

    expect(changes).toEqual([0.75, 1]);
    expect(state.pixelRatio).toBe(1);
  });

  it("REQ-PERF-06 a cap that lifts and comes back is judged again each time, once each", () => {
    const { returns, end } = play(
      (_, seconds) => (Math.floor(seconds / 60) % 2 === 0 ? 33.3 : HZ_60),
      180,
    );

    expect(end).toBe(MAX_PIXEL_RATIO);
    expect(returns).toHaveLength(2);
  });

  it("REQ-PERF-06 a cap that starts in the middle of the visit ends at the sharpest ratio, whenever it starts", () => {
    // The ratio is lowered on a median that is still half fast frames, and
    // how many depends on when the cap falls between two samples.
    for (let step = 0; step < 60; step += 1) {
      const startsAt = 30 + step / 60;
      const { returns, end } = play(
        (_, seconds) => (seconds < startsAt ? HZ_60 : 33.3),
        90,
      );

      expect(end, `a cap at ${startsAt} s`).toBe(MAX_PIXEL_RATIO);
      expect(returns).toHaveLength(1);
    }
  });

  it("REQ-PERF-06 work that turns slow in the middle of the visit, and that lowering helps, never sends the ratio back up", () => {
    for (let step = 0; step < 60; step += 1) {
      const startsAt = 30 + step / 60;
      const { returns, end } = play(
        (ratio, seconds) => (seconds < startsAt ? HZ_60 : 15 + 20 * ratio),
        90,
      );

      expect(end).toBe(MIN_PIXEL_RATIO);
      expect(returns, `slow from ${startsAt} s`).toEqual([]);
    }
  });

  it("REQ-PERF-06 a start slowed by its own work still ends at the sharpest ratio under a cap", () => {
    // The first frames on a phone page, measured: one long frame lowers the
    // ratio at once, and says nothing of what that ratio costs.
    for (const start of [
      [950, 154, 37],
      [950, 150, 150, 150, 150, 120, 120, 120, 120],
    ]) {
      let drawn = 0;
      const { returns, changes, end } = play(() => {
        drawn += 1;
        return start[drawn - 1] ?? 33.3;
      }, 60);

      expect(end).toBe(MAX_PIXEL_RATIO);
      expect(returns).toHaveLength(1);
      expect(changes.at(-1)?.at).toBeLessThan(15);
    }
  });

  it("REQ-PERF-06 a hitch while a sharper ratio is tried costs that one step and no more", () => {
    // The same start, then a second of 60 ms frames as 2 is tried.
    const start = [950, 154, 37];
    let drawn = 0;
    let triedAt = Number.POSITIVE_INFINITY;
    const { changes, end } = play((ratio, seconds) => {
      drawn += 1;
      if (drawn > start.length && ratio === MAX_PIXEL_RATIO) {
        triedAt = Math.min(triedAt, seconds);
      }
      const isHitch = seconds >= triedAt && seconds < triedAt + 1;
      return start[drawn - 1] ?? (isHitch ? 60 : 33.3);
    }, 120);

    expect(changes.at(-2)).toMatchObject({ to: 2, onTrial: true });
    expect(end).toBe(1.5);
  });

  it("REQ-PERF-06 the ratio settles: every way up counted, a slow visit changes it a few times and then never again", () => {
    const heat = (seconds: number) => 1 + 1.5 * Math.min(seconds / 180, 1);
    const visits: Array<[string, FrameTime, number, number]> = [
      ["a cap", () => 33.3, 1, 10],
      // Two ratios read slow by the start, so each is tried after the return.
      ["a cap after a slow start", (_, s) => (s < 1 ? 950 : 33.3), 3, 15],
      ["a slow GPU", (r) => onScreen(10 + 15 * r ** 2), 2, 15],
      [
        "heat under a cap",
        (r, s) => onScreen((8 + 4 * r ** 2) * heat(s), 2 * HZ_60),
        4,
        200,
      ],
      [
        "a page busy for 8 s, then a slow GPU",
        (r, s) => (s < 8 ? 50 : 20 + 5 * r ** 2),
        3,
        25,
      ],
    ];
    for (const [name, frameTime, mostRises, settledBy] of visits) {
      const { changes } = play(frameTime, 600);
      const rises = changes.filter(
        ({ to }, index) => to > (changes[index - 1]?.to ?? MAX_PIXEL_RATIO),
      );

      expect(rises.length, name).toBeLessThanOrEqual(mostRises);
      expect(changes.at(-1)?.at, name).toBeLessThan(settledBy);
    }
  });

  it("REQ-PERF-06 a sharper ratio tried from the one gone back to is given up at once when slower, and never tried again", () => {
    // 33.3 ms up to 1, 50 ms above.
    const { changes, end } = play(
      (ratio) => onScreen(10 + 15 * ratio ** 2),
      300,
    );

    expect(changes.slice(-3)).toMatchObject([
      { to: 1, onTrial: false },
      { to: 1.25, onTrial: true },
      { to: 1, onTrial: false },
    ]);
    const [, tried, givenUp] = changes.slice(-3);
    expect((givenUp?.at ?? 0) - (tried?.at ?? 0)).toBeLessThan(1.1);
    expect(end).toBe(1);
  });

  it("REQ-PERF-06 a slow GPU that lowering helps keeps the lower ratio", () => {
    // 44 ms of work at 2, 14 ms at 1. The one rise is the usual try of the
    // next ratio up once frames are fast.
    const helped = play((ratio) => onScreen(4 + 10 * ratio ** 2), 60);
    expect(helped.changes.map(({ to }) => to)).toEqual([1.5, 1.25, 1, 1.25, 1]);

    // 70 ms at 2, 18.4 ms at the floor: still slow there, and the only
    // ratio as quick is 1, two frames of the screen like the floor.
    const slow = play((ratio) => onScreen(10 + 15 * ratio ** 2), 60);
    expect(slow.end).toBe(1);
    expect(slow.fps).toBeGreaterThan(29);

    // With no screen to round to, each step down is seen for what it gives.
    const unrounded = play((ratio) => 20 + 20 * ratio ** 2, 60);
    expect(unrounded.end).toBe(MIN_PIXEL_RATIO);
    expect(unrounded.returns).toEqual([]);
  });

  it("REQ-PERF-06 a phone that heats up under a cap ends at the sharpest ratio that costs it no frame", () => {
    const heating: FrameTime = (ratio, seconds) =>
      onScreen(
        (8 + 4 * ratio ** 2) * (1 + 1.5 * Math.min(seconds / 180, 1)),
        2 * HZ_60,
      );
    const { end, changes } = play(heating, 600);

    expect(end).toBe(1);
    expect(heating(1, 600)).toBe(heating(MIN_PIXEL_RATIO, 600));
    expect(heating(1.25, 600)).toBeGreaterThan(heating(1, 600));
    expect(changes.at(-1)?.at).toBeLessThan(200);
  });

  it("REQ-PERF-06 a phone that heats up with no cap never goes back up while it is slow", () => {
    const heating: FrameTime = (ratio, seconds) =>
      (5 + 5 * ratio ** 2) * (1 + 2 * Math.min(seconds / 180, 1));
    const { changes, end } = play(heating, 600);
    const lastDown = changes.findLastIndex(({ to }) => to === end);

    expect(end).toBeLessThan(MAX_PIXEL_RATIO);
    expect(changes.slice(lastDown + 1)).toEqual([]);
    expect(changes.length).toBeLessThanOrEqual(12);
  });

  it("REQ-PERF-06 a ratio that failed straight after a rise is not gone back to", () => {
    const failed: Resolution = {
      ...held(MIN_PIXEL_RATIO, LOWER_AFTER_MS),
      failedAt: 1.5,
      tried: [
        { pixelRatio: 1.5, frameMs: 33.3 },
        { pixelRatio: 1.25, frameMs: 33.3 },
        { pixelRatio: 1, frameMs: 33.3 },
      ],
    };
    const next = nextResolution(failed, {
      medianFrameMs: 33.3,
      recentFrameMs: 33.3,
      elapsedMs: 0,
      devicePixelRatio: 2,
    });

    expect(next.pixelRatio).toBe(1.25);
  });

  it("REQ-PERF-06 a hitch does not cost a capped field its ratio, just after the return or later", () => {
    for (const hitchAt of [4.2, 5, 9, 30]) {
      const { returns, end } = play(
        (_, seconds) =>
          seconds > hitchAt && seconds < hitchAt + 1.2 ? 60 : 33.3,
        60,
      );
      expect(end).toBe(MAX_PIXEL_RATIO);
      expect(returns).toHaveLength(1);
    }
  });

  it("REQ-PERF-06 a slow spell of some seconds does not cost a capped field its ratio, nor does a second or a third", () => {
    const spells: Array<[number, number]> = [
      [40, 2],
      [50, 2.5],
      [60, 3],
      [66.7, 3],
      // Quicker for a second, but not fast.
      [20.8, 1],
    ];
    for (const [frameMs, length] of spells) {
      for (const starts of [[30], [30, 90, 150]]) {
        const { end } = play(
          (_, seconds) =>
            starts.some((at) => seconds > at && seconds < at + length)
              ? frameMs
              : 33.3,
          300,
        );
        expect(end, `${starts.length} of ${length} s at ${frameMs} ms`).toBe(
          MAX_PIXEL_RATIO,
        );
      }
    }
  });

  it("REQ-PERF-06 slow spells that keep coming for ten minutes change the ratio ever less often", () => {
    for (const other of [50, 20.8]) {
      const { changes } = play(
        (_, seconds) => (Math.floor(seconds / 10) % 2 === 0 ? 33.3 : other),
        600,
      );
      const between = (from: number, to: number) =>
        changes.filter(({ at }) => at >= from && at < to).length;

      expect(changes.length, `${other} ms`).toBeLessThanOrEqual(50);
      expect(between(300, 600), `${other} ms`).toBeLessThanOrEqual(10);
    }
  });

  it("REQ-PERF-06 a hitch at the lowest ratio does not send a slow GPU back to one that is slower", () => {
    // 66.7 ms at 2, 33.3 ms at the floor, reached 3.25 s in.
    const work: FrameTime = (ratio, seconds) =>
      ratio === MIN_PIXEL_RATIO && seconds < 6
        ? 60
        : onScreen(20 + 10 * ratio ** 2);
    const { end, fps } = play(work, 60);

    expect(onScreen(20 + 10 * end ** 2)).toBeCloseTo(2 * HZ_60, 6);
    expect(fps).toBeGreaterThan(28);
  });

  it("REQ-PERF-06 a page busy while it loads is judged again once its frames are quicker", () => {
    // The page's own work holds every ratio to 50 ms for the first 8 s.
    const busy = (after: FrameTime): FrameTime => {
      return (ratio, seconds) => (seconds < 8 ? 50 : after(ratio, seconds));
    };

    const capped = play(
      busy(() => 33.3),
      60,
    );
    expect(capped.end).toBe(MAX_PIXEL_RATIO);
    expect(capped.returns).toHaveLength(2);

    const slowGpu = play(
      busy((ratio) => 20 + 6 * ratio ** 2),
      60,
    );
    expect(slowGpu.end).toBeLessThanOrEqual(1);
  });

  it("REQ-PERF-06 REQ-ENG-07 a field paused and run again goes on from where it was", () => {
    // Paused on the way down, at the return and long after it: the time
    // away is never counted, and the first frames back are slow.
    for (const pausedAt of [1, 2.4, 4, 20]) {
      const before = play(() => 33.3, pausedAt);
      const after = play(
        (_, seconds) => (seconds < 0.3 ? 80 : 33.3),
        60,
        before,
      );

      expect(after.end).toBe(MAX_PIXEL_RATIO);
      expect(before.returns.length + after.returns.length).toBe(1);
    }
  });

  it("REQ-PERF-06 a zoom while the ratio is held for a cap is followed at once and does not lower it further", () => {
    const { state } = play(() => 33.3, 20);
    const sample = { medianFrameMs: 33.3, recentFrameMs: 33.3, elapsedMs: 250 };
    let zoomed = nextResolution(state, { ...sample, devicePixelRatio: 1.8 });
    expect(zoomed.pixelRatio).toBe(1.8);

    for (let elapsed = 0; elapsed < 60_000; elapsed += 250) {
      zoomed = nextResolution(zoomed, { ...sample, devicePixelRatio: 1.8 });
    }
    expect(zoomed.pixelRatio).toBe(1.8);
  });

  it("REQ-PERF-06 a zoom on the way down never sends the ratio above the device's own", () => {
    const lowered = play(() => 33.3, 3).state;
    let state = lowered;
    for (let elapsed = 0; elapsed < 20_000; elapsed += 250) {
      state = nextResolution(state, {
        medianFrameMs: 33.3,
        recentFrameMs: 33.3,
        elapsedMs: 250,
        devicePixelRatio: 1.1,
      });
      expect(state.pixelRatio).toBeLessThanOrEqual(1.1);
    }
    expect(state.pixelRatio).toBe(1.1);
  });
});
