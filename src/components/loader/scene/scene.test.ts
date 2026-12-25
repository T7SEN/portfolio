import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { loaderCopy, loaderStepNumber } from "@/content/loader";
import { colors } from "@/tokens/colors";

import { ENTRANCE_MS } from "../loader-config";

import { createLoaderScene, RIPPLE_MS, sceneLayout } from "./index";
import type { SceneOptions } from "./types";
import { buildWorld, PLATE_STOPS } from "./world";

// jsdom has no canvas, so the scene draws into a stub that counts its calls.
function stubContext() {
  const calls = new Map<string, number>();
  const fills: string[] = [];
  const rects: number[][] = [];
  const arcs: number[][] = [];
  const transforms: number[][] = [];
  const moves: number[][] = [];
  const modes: string[] = [];
  const state = {
    fillStyle: "" as unknown,
    strokeStyle: "" as unknown,
    lineWidth: 1,
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
    shadowBlur: 0,
    shadowColor: "",
  };
  const count = (name: string) => () => {
    calls.set(name, (calls.get(name) ?? 0) + 1);
  };
  const ctx = {
    ...state,
    fillRect(...rect: number[]) {
      count("fillRect")();
      fills.push(String(this.fillStyle));
      rects.push(rect);
    },
    fill() {
      count("fill")();
      modes.push(this.globalCompositeOperation);
    },
    clearRect: count("clearRect"),
    setTransform(...matrix: number[]) {
      count("setTransform")();
      transforms.push(matrix);
    },
    beginPath: count("beginPath"),
    moveTo: count("moveTo"),
    lineTo: count("lineTo"),
    arc(...circle: number[]) {
      count("arc")();
      arcs.push(circle);
    },
    ellipse: count("ellipse"),
    stroke: count("stroke"),
    save: count("save"),
    restore: count("restore"),
    translate(...by: number[]) {
      count("translate")();
      moves.push(by);
    },
    scale: count("scale"),
    createRadialGradient: () => ({ addColorStop() {} }),
  };
  const reset = () => {
    calls.clear();
    fills.length = 0;
    modes.length = 0;
    rects.length = 0;
    arcs.length = 0;
    transforms.length = 0;
    moves.length = 0;
  };
  return {
    ctx,
    calls,
    fills,
    modes,
    rects,
    arcs,
    transforms,
    moves,
    reset,
    n: (name: string) => calls.get(name) ?? 0,
  };
}

function stubCanvas(ctx: unknown) {
  return {
    width: 0,
    height: 0,
    getContext: () => ctx,
  } as unknown as HTMLCanvasElement;
}

let queue: FrameRequestCallback[] = [];
let requested = 0;
function frame(time: number) {
  const due = queue;
  queue = [];
  for (const cb of due) cb(time);
}

beforeEach(() => {
  queue = [];
  requested = 0;
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    queue.push(cb);
    return ++requested;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {
    queue = [];
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const desktop = (extra: Partial<SceneOptions> = {}): SceneOptions => ({
  width: 1280,
  height: 800,
  pixelRatio: 2,
  phone: false,
  ...extra,
});

const ready = { done: 4, test: null, ready: true };

describe("the loader's scene", () => {
  test("REQ-LOAD-01 the first frame paints the void over the whole canvas, then says so once", () => {
    const s = stubContext();
    const canvas = stubCanvas(s.ctx);
    const onFirstFrame = vi.fn();
    createLoaderScene(canvas, desktop({ onFirstFrame }));
    expect(canvas.width).toBe(2560);
    expect(canvas.height).toBe(1600);
    expect(onFirstFrame).not.toHaveBeenCalled();
    frame(100);
    expect(s.fills[0]).toBe("rgba(7,7,10,1.000)");
    expect(s.rects[0]).toEqual([0, 0, 1280, 800]);
    expect(s.transforms.at(-1)).toEqual([2, 0, 0, 2, 0, 0]);
    expect(colors.void).toBe("#07070A");
    expect(onFirstFrame).toHaveBeenCalledTimes(1);
    // Before the entrance only the void is drawn.
    expect(s.n("stroke")).toBe(0);
    frame(116);
    expect(onFirstFrame).toHaveBeenCalledTimes(1);
  });

  test("REQ-LOAD-01 the entrance brings the stars, the grid and the hole in", () => {
    const s = stubContext();
    const scene = createLoaderScene(stubCanvas(s.ctx), desktop());
    frame(0);
    scene.enter();
    frame(16);
    s.reset();
    frame(16 + ENTRANCE_MS);
    // The grid alone draws lines before any step has ended.
    expect(s.n("lineTo")).toBeGreaterThan(1000);
    expect(s.n("stroke")).toBeGreaterThan(5);
    // The hole, a black disc at its place.
    const { cx, cy, hole } = sceneLayout(1280, 800, false);
    expect(s.arcs.map((arc) => arc.slice(0, 3))).toContainEqual([cx, cy, hole]);
    // One dot for each star and each waiting piece of matter.
    const { starCount, pieceCount } = buildWorld(false);
    expect(s.n("arc")).toBeGreaterThanOrEqual(starCount + pieceCount);
  });

  test("REQ-LOAD-01 frames repeat: the same reports at the same times draw the same", () => {
    const run = () => {
      const s = stubContext();
      const scene = createLoaderScene(stubCanvas(s.ctx), desktop());
      frame(0);
      scene.enter();
      scene.setProgress({ done: 2, test: 0.4, ready: false });
      frame(800);
      s.reset();
      frame(1300);
      return [...s.calls.entries()].sort();
    };
    expect(run()).toEqual(run());
  });

  test("REQ-LOAD-01 light effort draws fewer streams and a coarser grid", () => {
    const counts = (effort: "full" | "light") => {
      const s = stubContext();
      const scene = createLoaderScene(stubCanvas(s.ctx), desktop());
      frame(0);
      scene.enter();
      scene.setEffort(effort);
      // The entrance over, so the matter draws: wave 3 streams, wave 4 waits.
      frame(16);
      scene.setProgress({ done: 2, test: 0.5, ready: false });
      frame(1500);
      s.reset();
      frame(1600);
      return { lines: s.n("lineTo"), dots: s.n("arc") };
    };
    const light = counts("light");
    const full = counts("full");
    // Lines are the grid's for the most part, dots the waiting matter's.
    expect(light.lines).toBeLessThan(full.lines / 2);
    expect(light.dots).toBeLessThan(full.dots);
  });

  test("REQ-LOAD-01 the ripple resolves only once the page is wholly uncovered, then stops drawing", async () => {
    const s = stubContext();
    const scene = createLoaderScene(stubCanvas(s.ctx), desktop());
    frame(0);
    scene.enter();
    scene.setProgress(ready);
    frame(2000);
    const done = vi.fn();
    void scene.exit().then(done);
    frame(2100);
    frame(2100 + RIPPLE_MS * 0.6);
    await Promise.resolve();
    expect(done).not.toHaveBeenCalled();
    expect(s.modes).toContain("destination-out");
    s.reset();
    frame(2100 + RIPPLE_MS);
    await Promise.resolve();
    expect(done).toHaveBeenCalledTimes(1);
    expect(s.n("clearRect")).toBe(1);
    expect(s.n("fillRect")).toBe(0);
    expect(queue).toHaveLength(0);
  });

  test("REQ-LOAD-01 a second exit call shares the ripple already playing", async () => {
    const s = stubContext();
    const scene = createLoaderScene(stubCanvas(s.ctx), desktop());
    frame(0);
    scene.enter();
    scene.setProgress(ready);
    frame(1500);
    const first = scene.exit();
    expect(scene.exit()).toBe(first);
    const done = vi.fn();
    void first.then(done);
    frame(1600);
    frame(1600 + RIPPLE_MS * 0.9);
    expect(s.modes).toContain("destination-out");
    await Promise.resolve();
    expect(done).not.toHaveBeenCalled();
    frame(1600 + RIPPLE_MS);
    await Promise.resolve();
    expect(done).toHaveBeenCalledTimes(1);
  });

  test("REQ-LOAD-01 dispose stops the loop, is safe twice and settles a pending exit", async () => {
    const s = stubContext();
    const scene = createLoaderScene(stubCanvas(s.ctx), desktop());
    frame(0);
    const done = vi.fn();
    void scene.exit().then(done);
    scene.dispose();
    scene.dispose();
    await Promise.resolve();
    expect(done).toHaveBeenCalledTimes(1);
    expect(queue).toHaveLength(0);
    s.reset();
    scene.setProgress(ready);
    scene.resize(100, 100, 1, true);
    frame(500);
    expect(s.calls.size).toBe(0);
    await expect(scene.exit()).resolves.toBeUndefined();
  });

  test("REQ-LOAD-01 a resize sizes the backing store and draws again at once", () => {
    const s = stubContext();
    const canvas = stubCanvas(s.ctx);
    const scene = createLoaderScene(canvas, desktop());
    frame(0);
    s.reset();
    scene.resize(375, 812, 3, true);
    expect(canvas.width).toBe(1125);
    expect(canvas.height).toBe(2436);
    expect(s.n("fillRect")).toBe(1);
  });

  test("REQ-LOAD-01 REQ-A11Y-06 a resize across the phone breakpoint takes the phone's layout, the hole and the label's patch with it", () => {
    const s = stubContext();
    const scene = createLoaderScene(stubCanvas(s.ctx), desktop());
    frame(0);
    scene.enter();
    frame(16);
    frame(16 + ENTRANCE_MS);
    s.reset();
    scene.resize(375, 812, 3, true);
    const phone = sceneLayout(375, 812, true);
    expect(s.arcs.map((arc) => arc.slice(0, 3))).toContainEqual([
      phone.cx,
      phone.cy,
      phone.hole,
    ]);
    expect(s.moves).toContainEqual([phone.cx, phone.plateY]);
  });

  test("REQ-LOAD-01 without a 2D context the scene does nothing and its exit settles at once", async () => {
    const scene = createLoaderScene(stubCanvas(null), desktop());
    expect(queue).toHaveLength(0);
    scene.enter();
    scene.setProgress(ready);
    await expect(scene.exit()).resolves.toBeUndefined();
    scene.dispose();
  });

  test("REQ-LOAD-01 the phone sizing: a 15 px hole, a 22 px grid, the label below the hole", () => {
    const phone = sceneLayout(375, 812, true);
    const wide = sceneLayout(1280, 800, false);
    expect(phone).toMatchObject({ hole: 15, spacing: 22, cx: 187.5, cy: 366 });
    expect(wide).toMatchObject({ hole: 19, spacing: 28, cx: 640, cy: 354 });
    expect(phone.labelTop - phone.cy).toBe(150);
    expect(wide.labelTop - wide.cy).toBe(178);
  });

  test("REQ-A11Y-06 the label's dark patch is dense under the whole step number, so a comet behind it leaves the violet its contrast, and eases out to nothing at its rim", () => {
    // The patch at a share of its radius, as the gradient draws it.
    const patchAt = (r: number) => {
      const next = PLATE_STOPS.findIndex(([at]) => at >= r);
      const [toAt, to] = PLATE_STOPS[next] ?? [1, 0];
      const [fromAt, from] = PLATE_STOPS[next - 1] ?? [0, to];
      return toAt === fromAt
        ? to
        : from + ((to - from) * (r - fromAt)) / (toAt - fromAt);
    };
    // Geist Mono: 0.6em a letter and the label's tracking (loader-cover.tsx).
    const sizes = [
      { layout: sceneLayout(1280, 800, false), px: 12, tracking: 0.16 },
      { layout: sceneLayout(375, 812, true), px: 12, tracking: 0.14 },
    ];
    for (const { layout, px, tracking } of sizes) {
      for (const step of [1, 2, 3, 4] as const) {
        const letters =
          loaderStepNumber(step).length + loaderCopy.steps[step].length;
        const half = (letters * (0.6 + tracking) * px + 0.9 * px) / 2;
        for (const y of [layout.labelTop, layout.labelTop + 1.4 * px]) {
          const r = Math.hypot(
            half / layout.plateW,
            (y - layout.plateY) / layout.plateH,
          );
          expect(patchAt(r)).toBeGreaterThanOrEqual(0.93);
        }
      }
    }
    expect(PLATE_STOPS.at(-1)).toEqual([1, 0]);
    const strengths = PLATE_STOPS.map(([, strength]) => strength);
    expect(strengths).toEqual([...strengths].sort((a, b) => b - a));
  });
});
