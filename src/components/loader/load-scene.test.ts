import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { loadLoaderScene } from "./load-scene";
import { createLoaderScene } from "./scene";
import type { SceneOptions } from "./scene/types";
import type { FromWorker, ToWorker } from "./scene/worker";

/** A worker that records what it is told and answers as the test says. */
class FakeWorker {
  static made: FakeWorker[] = [];
  onmessage: ((event: { data: FromWorker }) => void) | null = null;
  onerror: (() => void) | null = null;
  readonly told: ToWorker[] = [];
  readonly handed: Transferable[] = [];
  readonly terminate = vi.fn();

  constructor(readonly address: URL) {
    FakeWorker.made.push(this);
  }

  postMessage(message: ToWorker, handOver: Transferable[]) {
    this.told.push(message);
    this.handed.push(...handOver);
  }

  say(data: FromWorker) {
    this.onmessage?.({ data });
  }
}

const offscreen = {} as OffscreenCanvas;
const canvas = {
  transferControlToOffscreen: () => offscreen,
} as unknown as HTMLCanvasElement;
const OPTIONS: SceneOptions = {
  width: 1280,
  height: 800,
  pixelRatio: 2,
  phone: false,
};

function start(signal = new AbortController().signal) {
  const loading = loadLoaderScene(signal);
  const worker = FakeWorker.made[0];
  if (worker === undefined) throw new Error("No worker started");
  return { loading, worker };
}

async function drawing(onFirstFrame?: () => void) {
  const { loading, worker } = start();
  worker.say({ type: "here", canDraw: true });
  const create = await loading;
  return { worker, scene: create(canvas, { ...OPTIONS, onFirstFrame }) };
}

/** Whether a promise has settled by now. */
async function hasEnded(promise: Promise<void>) {
  let ended = false;
  void promise.then(() => {
    ended = true;
  });
  await Promise.resolve();
  await Promise.resolve();
  return ended;
}

beforeEach(() => {
  FakeWorker.made = [];
  vi.stubGlobal("Worker", FakeWorker);
  // jsdom has no offscreen canvas.
  HTMLCanvasElement.prototype.transferControlToOffscreen = () => offscreen;
});

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(
    HTMLCanvasElement.prototype,
    "transferControlToOffscreen",
  );
});

describe("the loader's scene in a worker", () => {
  test("REQ-LOAD-01 the worker gets the canvas and every call, and says when the first frame shows", async () => {
    const onFirstFrame = vi.fn();
    const { worker, scene } = await drawing(onFirstFrame);
    expect(worker.told).toEqual([
      { type: "start", canvas: offscreen, options: OPTIONS },
    ]);
    expect(worker.handed).toEqual([offscreen]);
    const progress = { done: 2, test: 0.5, ready: false };
    scene.enter();
    scene.setProgress(progress);
    scene.setEffort("light");
    scene.resize(375, 812, 3, true);
    expect(worker.told.slice(1)).toEqual([
      { type: "enter" },
      { type: "progress", progress },
      { type: "effort", effort: "light" },
      { type: "resize", width: 375, height: 812, pixelRatio: 3, phone: true },
    ]);
    expect(onFirstFrame).not.toHaveBeenCalled();
    worker.say({ type: "drawn" });
    expect(onFirstFrame).toHaveBeenCalledTimes(1);
  });

  test("REQ-LOAD-01 the exit ends when the worker says the page is uncovered, and a second call shares the first", async () => {
    const { worker, scene } = await drawing();
    const exit = scene.exit();
    expect(scene.exit()).toBe(exit);
    expect(worker.told.filter(({ type }) => type === "exit")).toHaveLength(1);
    expect(await hasEnded(exit)).toBe(false);
    worker.say({ type: "gone" });
    expect(await hasEnded(exit)).toBe(true);
  });

  test("REQ-LOAD-01 a worker that breaks never keeps the page covered: an exit under way ends, and a later one ends at once", async () => {
    const during = await drawing();
    const exit = during.scene.exit();
    during.worker.onerror?.();
    expect(await hasEnded(exit)).toBe(true);
    FakeWorker.made = [];
    const before = await drawing();
    before.worker.onerror?.();
    expect(await hasEnded(before.scene.exit())).toBe(true);
  });

  test("REQ-LOAD-01 REQ-ENG-07 disposing ends the worker, and an exit under way with it", async () => {
    const { worker, scene } = await drawing();
    const exit = scene.exit();
    scene.dispose();
    expect(worker.terminate).toHaveBeenCalled();
    expect(await hasEnded(exit)).toBe(true);
  });

  test("REQ-LOAD-01 REQ-ENG-07 a worker the cover no longer needs is let go before it draws", () => {
    const cover = new AbortController();
    const { worker } = start(cover.signal);
    expect(worker.terminate).not.toHaveBeenCalled();
    cover.abort();
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });
});

describe("the page draws the loader's scene itself", () => {
  const load = () => loadLoaderScene(new AbortController().signal);

  test("REQ-LOAD-01 where the browser has no worker, or no canvas a worker can draw on", async () => {
    vi.stubGlobal("Worker", undefined);
    expect(await load()).toBe(createLoaderScene);
    vi.stubGlobal("Worker", FakeWorker);
    Reflect.deleteProperty(
      HTMLCanvasElement.prototype,
      "transferControlToOffscreen",
    );
    expect(await load()).toBe(createLoaderScene);
    expect(FakeWorker.made).toHaveLength(0);
  });

  test("REQ-LOAD-01 REQ-SEC-02 where a policy refuses the worker", async () => {
    vi.stubGlobal(
      "Worker",
      class {
        constructor() {
          throw new DOMException("refused", "SecurityError");
        }
      },
    );
    expect(await load()).toBe(createLoaderScene);
  });

  test("REQ-LOAD-01 where the worker does not load, or has no 2D canvas, and that worker is let go", async () => {
    const broken = start();
    broken.worker.onerror?.();
    expect(await broken.loading).toBe(createLoaderScene);
    expect(broken.worker.terminate).toHaveBeenCalled();
    FakeWorker.made = [];
    const blind = start();
    blind.worker.say({ type: "here", canDraw: false });
    expect(await blind.loading).toBe(createLoaderScene);
    expect(blind.worker.terminate).toHaveBeenCalled();
  });
});
