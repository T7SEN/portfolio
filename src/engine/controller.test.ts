import {
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
  vi,
  type MockInstance,
} from "vitest";

import {
  FRAME_RATE_INTERVAL_MS,
  PARTICLES,
  PROBE,
  SCREEN_CHECK,
} from "./config";
import { createEngine } from "./index";
import type {
  Backend,
  Engine,
  EngineEvent,
  EngineOptions,
  Environment,
  PassCard,
  PassId,
  Runtime,
  RuntimeFactory,
  RuntimeOptions,
  TierReason,
} from "./types";

// A desktop with a real adapter: the decision table sends it to the probe.
const DESKTOP: Environment = {
  saveData: false,
  coarsePointer: false,
  hasWebGpu: true,
  adapter: {
    isFallbackAdapter: false,
    maxStorageBufferBindingSize: 2 ** 30,
    maxBufferSize: 2 ** 30,
  },
};
const NO_WEBGPU: Partial<Environment> = { hasWebGpu: false, adapter: null };

const facts =
  (overrides: Partial<Environment> = {}) =>
  (): Promise<Environment> =>
    Promise.resolve({ ...DESKTOP, ...overrides });

interface StubRuntime extends Runtime {
  readonly options: RuntimeOptions;
  readonly log: string[];
  running: boolean;
  isDisposed: boolean;
  /** Reports one drawn frame, as the real runtime does after each render. */
  frame(frameMs?: number): void;
  lose(): void;
}

/** What the factory does with a request: the live backend, or a rejection. */
type Outcome = Backend | "reject";

function stubRuntimes(outcomes: readonly Outcome[] = []) {
  const built: StubRuntime[] = [];
  const requests: RuntimeOptions[] = [];

  const factory: RuntimeFactory = (options) => {
    const outcome = outcomes[requests.length] ?? options.backend;
    requests.push(options);
    if (outcome === "reject") {
      return Promise.reject(new Error("no backend can start"));
    }

    const stub: StubRuntime = {
      options,
      backend: outcome,
      particleCount: options.particleCount[outcome],
      // The stub draws the look it was asked for.
      look: options.look,
      log: [],
      running: false,
      isDisposed: false,
      run() {
        stub.running = true;
        stub.log.push("run");
      },
      pause() {
        stub.running = false;
        stub.log.push("pause");
      },
      drawStill() {
        stub.log.push("drawStill");
        return Promise.resolve();
      },
      setPointer(x, y, active) {
        stub.log.push(`pointer ${x} ${y} ${active}`);
      },
      setStory(chapter, progress) {
        stub.log.push(`story ${chapter} ${progress}`);
      },
      setStage(stages) {
        stub.log.push(`stage ${JSON.stringify(stages)}`);
      },
      setPasses(cards) {
        stub.log.push(`passes ${JSON.stringify(cards)}`);
      },
      setSky(view) {
        stub.log.push(`sky ${JSON.stringify(view)}`);
      },
      playEgg(egg) {
        stub.log.push(`egg ${egg}`);
      },
      ripple() {
        stub.log.push("ripple");
      },
      carry(move) {
        stub.log.push(`carry ${move === null ? "null" : move.type}`);
      },
      setAudio(levels) {
        stub.log.push(`audio ${JSON.stringify(levels)}`);
      },
      dispose() {
        stub.isDisposed = true;
        stub.log.push("dispose");
        return Promise.resolve();
      },
      frame(frameMs = 10) {
        options.onFrame(frameMs);
      },
      lose() {
        options.onLost("the device is gone");
      },
    };
    built.push(stub);
    return Promise.resolve(stub);
  };

  const loadRuntime = vi.fn(() => Promise.resolve(factory));
  return { built, requests, factory, loadRuntime };
}

class FakeObserver {
  static instances: FakeObserver[] = [];
  readonly observed: Element[] = [];
  disconnected = false;

  constructor(private readonly callback: IntersectionObserverCallback) {
    FakeObserver.instances.push(this);
  }

  observe(element: Element): void {
    this.observed.push(element);
  }

  disconnect(): void {
    this.disconnected = true;
  }

  report(isIntersecting: boolean): void {
    this.callback(
      [{ isIntersecting } as IntersectionObserverEntry],
      this as unknown as IntersectionObserver,
    );
  }
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

function nth<T>(list: readonly T[], index: number): T {
  const item = list[index];
  if (item === undefined) throw new Error(`nothing at index ${index}`);
  return item;
}

const count = <T>(list: readonly T[], item: T): number =>
  list.filter((entry) => entry === item).length;

/** A flat pass card, a tenth of the screen a side, centred at x. */
function card(pass: PassId, x: number): PassCard {
  return {
    pass,
    corners: [
      { x: x - 0.1, y: 0.1 },
      { x: x + 0.1, y: 0.1 },
      { x: x + 0.1, y: -0.1 },
      { x: x - 0.1, y: -0.1 },
    ],
  };
}

const engines: Engine[] = [];
let documentHidden = false;
// A renderer that cannot start is explained on the console outside
// production; the tests keep that quiet and read it from here.
let warnings: MockInstance<typeof console.warn>;

function setHidden(hidden: boolean): void {
  documentHidden = hidden;
  document.dispatchEvent(new Event("visibilitychange"));
}

/** Lets every promise chain that is ready to run finish. */
const settle = () => vi.advanceTimersByTimeAsync(0);

// The two loading signals the home page's loader moves on (REQ-LOAD-01).
// mount's events holds the other three, which the tests of the tier flow
// read; its log holds every event in the order sent, which the tests of the
// signals read.
const SIGNALS: ReadonlySet<EngineEvent["type"]> = new Set([
  "rendererStarted",
  "probeStarted",
]);

function mount(options: EngineOptions) {
  const host = document.createElement("div");
  document.body.append(host);
  const engine = createEngine(host, options);
  engines.push(engine);
  const events: EngineEvent[] = [];
  const log: EngineEvent[] = [];
  engine.on((event) => {
    log.push(event);
    if (!SIGNALS.has(event.type)) events.push(event);
  });
  const canvas = () => host.querySelector("canvas");
  return { host, engine, events, log, canvas };
}

async function startWith(
  options: EngineOptions,
  outcomes: readonly Outcome[] = [],
) {
  const stubs = stubRuntimes(outcomes);
  const mounted = mount({ loadRuntime: stubs.loadRuntime, ...options });
  void mounted.engine.start();
  await settle();
  return { ...mounted, stubs };
}

async function startTier2(options: EngineOptions = {}) {
  const started = await startWith({
    environment: facts(NO_WEBGPU),
    ...options,
  });
  return { ...started, runtime: nth(started.stubs.built, 0) };
}

/** Plays the probe's window alone: a warm-up, then frames of one length. */
async function playWindow(runtime: StubRuntime, frameMs: number, frames = 30) {
  await vi.advanceTimersByTimeAsync(PROBE.warmupMs);
  for (let index = 0; index < frames; index += 1) runtime.frame(frameMs);
  await vi.advanceTimersByTimeAsync(PROBE.durationMs - PROBE.warmupMs);
  await settle();
}

/** Plays the check of the screen that follows a slow window. */
async function playScreenCheck() {
  await vi.advanceTimersByTimeAsync(SCREEN_CHECK.durationMs);
  await settle();
}

/**
 * Plays one whole probe. The fake timers run animation frames every 16 ms, so
 * the screen is never the limit unless a test holds it (holdScreen).
 */
async function playProbe(runtime: StubRuntime, frameMs: number, frames = 30) {
  await playWindow(runtime, frameMs, frames);
  const isSlow = frameMs > PROBE.passMedianMs && frames >= PROBE.minFrames;
  if (isSlow) await playScreenCheck();
}

/** A screen, or a browser, that shows a frame every this many ms. */
function holdScreen(frameMs: number): void {
  vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) =>
    setTimeout(() => run(performance.now()), frameMs),
  );
  vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
}

async function startTier1(options: EngineOptions = {}) {
  const started = await startWith({ environment: facts(), ...options });
  const runtime = nth(started.stubs.built, 0);
  await playProbe(runtime, 10);
  return { ...started, runtime };
}

beforeEach(() => {
  vi.useFakeTimers();
  warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
  documentHidden = false;
  FakeObserver.instances = [];
  Object.defineProperty(document, "hidden", {
    configurable: true,
    get: () => documentHidden,
  });
});

afterEach(async () => {
  await Promise.all(engines.splice(0).map((engine) => engine.dispose()));
  document.body.replaceChildren();
  Reflect.deleteProperty(document, "hidden");
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("commands and events", () => {
  test("REQ-ENG-03 REQ-ENG-09 REQ-NAV-05 REQ-SND-03 REQ-FORM-05 REQ-MOT-02 the engine offers twelve commands, on and dispose", () => {
    const { engine } = mount({});

    expect(Object.keys(engine).sort()).toEqual([
      "carry",
      "dispose",
      "on",
      "playEgg",
      "ripple",
      "setAudio",
      "setCalm",
      "setPasses",
      "setPointer",
      "setSky",
      "setStage",
      "setStory",
      "setTier",
      "start",
    ]);
  });

  test("REQ-ENG-03 tierChosen, ready and frameRate carry their payloads and nothing more", async () => {
    const { events, runtime } = await startTier2();
    expect(events).toEqual([
      { type: "tierChosen", tier: 2, reason: "no-webgpu" },
    ]);

    for (let index = 0; index < 60; index += 1) runtime.frame();
    await vi.advanceTimersByTimeAsync(FRAME_RATE_INTERVAL_MS);

    expect(events).toEqual([
      { type: "tierChosen", tier: 2, reason: "no-webgpu" },
      {
        type: "ready",
        tier: 2,
        particles: PARTICLES.tier2Desktop,
        look: "halftone",
      },
      { type: "frameRate", fps: 60 },
    ]);
  });

  test("REQ-ENG-03 ready is sent once the tier has drawn a frame, and start resolves with it", async () => {
    const stubs = stubRuntimes();
    const { engine, events } = mount({
      environment: facts(NO_WEBGPU),
      loadRuntime: stubs.loadRuntime,
    });
    let resolved = false;
    void engine.start().then(() => {
      resolved = true;
    });
    await settle();

    expect(events.map((event) => event.type)).toEqual(["tierChosen"]);
    expect(resolved).toBe(false);

    nth(stubs.built, 0).frame();
    nth(stubs.built, 0).frame();
    await settle();

    expect(events.map((event) => event.type)).toEqual(["tierChosen", "ready"]);
    expect(resolved).toBe(true);
    await expect(engine.start()).resolves.toBeUndefined();
  });

  test("REQ-ENG-03 an unsubscribed listener hears nothing more", async () => {
    const stubs = stubRuntimes();
    const { engine, events } = mount({
      environment: facts(NO_WEBGPU),
      loadRuntime: stubs.loadRuntime,
    });
    const heard: EngineEvent[] = [];
    const unsubscribe = engine.on((event) => {
      heard.push(event);
    });

    void engine.start();
    await settle();
    unsubscribe();
    nth(stubs.built, 0).frame();

    expect(heard).toEqual([
      { type: "rendererStarted", backend: "webgl2" },
      { type: "tierChosen", tier: 2, reason: "no-webgpu" },
    ]);
    expect(events).toHaveLength(2);
  });

  test("REQ-ENG-03 no event is sent after dispose", async () => {
    const { engine, events, runtime } = await startTier2();
    runtime.frame();
    const before = events.length;

    await engine.dispose();
    const late: EngineEvent[] = [];
    engine.on((event) => {
      late.push(event);
    });
    runtime.frame();
    runtime.lose();
    engine.setTier(1);
    engine.setCalm(true);
    engine.setStory("work", 0.5);
    engine.setPointer(0, 0, true);
    await engine.start();
    await vi.advanceTimersByTimeAsync(FRAME_RATE_INTERVAL_MS * 3);

    expect(events).toHaveLength(before);
    expect(late).toEqual([]);
  });

  test("REQ-ENG-03 a listener that throws does not stop the others", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const stubs = stubRuntimes();
    const { engine } = mount({
      environment: facts({ saveData: true }),
      loadRuntime: stubs.loadRuntime,
    });
    engine.on(() => {
      throw new Error("a broken listener");
    });
    const heard: EngineEvent[] = [];
    engine.on((event) => {
      heard.push(event);
    });

    await engine.start();

    expect(heard).toEqual([
      { type: "tierChosen", tier: 3, reason: "save-data" },
      { type: "ready", tier: 3, particles: 0 },
    ]);
    expect(errors).toHaveBeenCalledTimes(2);
  });

  test("REQ-ENG-03 setStory and setPointer sent before the runtime exists reach it when it does", async () => {
    const stubs = stubRuntimes();
    const { engine } = mount({
      environment: facts(NO_WEBGPU),
      loadRuntime: stubs.loadRuntime,
    });

    engine.setStory("hero", 0);
    engine.setStory("work", 0.25);
    engine.setPointer(0.5, -0.5, true);
    void engine.start();
    await settle();

    const first = nth(stubs.built, 0);
    expect(first.log.slice(0, 2)).toEqual([
      "story work 0.25",
      "pointer 0.5 -0.5 true",
    ]);

    engine.setStory("about", 1);
    engine.setPointer(-1, 1, false);
    expect(first.log.slice(-2)).toEqual([
      "story about 1",
      "pointer -1 1 false",
    ]);

    engine.setTier(2);
    await settle();
    expect(nth(stubs.built, 1).log.slice(0, 2)).toEqual([
      "story about 1",
      "pointer -1 1 false",
    ]);
  });

  test("REQ-ENG-03 REQ-SCR-01 setStage sent before the runtime exists reaches it ahead of the story, and again after a tier change", async () => {
    const stubs = stubRuntimes();
    const { engine } = mount({
      environment: facts(NO_WEBGPU),
      loadRuntime: stubs.loadRuntime,
    });
    const hero = { x: 0, y: -0.6, halfWidth: 0, halfHeight: 0 };
    const work = { x: 0.4, y: 0, halfWidth: 0.5, halfHeight: 1 };

    engine.setStage({ hero });
    engine.setStage({ hero, work });
    engine.setStory("work", 0.25);
    void engine.start();
    await settle();

    const first = nth(stubs.built, 0);
    expect(first.log.slice(0, 2)).toEqual([
      `stage ${JSON.stringify({ hero, work })}`,
      "story work 0.25",
    ]);

    engine.setStage({ hero });
    expect(first.log.at(-1)).toBe(`stage ${JSON.stringify({ hero })}`);

    engine.setTier(2);
    await settle();
    expect(nth(stubs.built, 1).log.slice(0, 2)).toEqual([
      `stage ${JSON.stringify({ hero })}`,
      "story work 0.25",
    ]);
  });

  test("REQ-ENG-03 REQ-ENG-09 setPasses sent before the runtime exists reaches it after the story, each call replaces the last, and the last cards reach a new runtime after a tier change", async () => {
    const stubs = stubRuntimes();
    const { engine } = mount({
      environment: facts(NO_WEBGPU),
      loadRuntime: stubs.loadRuntime,
    });

    engine.setPasses([card("points", -0.5)]);
    engine.setPasses([card("density", 0.5)]);
    engine.setStory("making-of", 0.5);
    void engine.start();
    await settle();

    const first = nth(stubs.built, 0);
    expect(first.log.slice(0, 2)).toEqual([
      "story making-of 0.5",
      `passes ${JSON.stringify([card("density", 0.5)])}`,
    ]);

    engine.setPasses([card("glow", 0)]);
    expect(first.log.at(-1)).toBe(
      `passes ${JSON.stringify([card("glow", 0)])}`,
    );

    engine.setTier(2);
    await settle();
    expect(nth(stubs.built, 1).log.slice(0, 2)).toEqual([
      "story making-of 0.5",
      `passes ${JSON.stringify([card("glow", 0)])}`,
    ]);
  });

  test("REQ-ENG-03 D-147 setSky sent before the runtime exists reaches it after the story, each call replaces the last, and the last view reaches a new runtime after a tier change", async () => {
    const stubs = stubRuntimes();
    const { engine } = mount({
      environment: facts(NO_WEBGPU),
      loadRuntime: stubs.loadRuntime,
    });
    const view = (at: number) => ({
      at,
      turn: 1,
      tilt: -0.5,
      horizon: null,
      reveal: [0, 0.5],
      trace: null,
    });

    engine.setSky(view(1));
    engine.setSky(view(2));
    engine.setStory("contact", 0.5);
    void engine.start();
    await settle();

    const first = nth(stubs.built, 0);
    expect(first.log.slice(0, 2)).toEqual([
      "story contact 0.5",
      `sky ${JSON.stringify(view(2))}`,
    ]);

    engine.setSky(view(3));
    expect(first.log.at(-1)).toBe(`sky ${JSON.stringify(view(3))}`);

    engine.setTier(2);
    await settle();
    const second = nth(stubs.built, 1);
    expect(second.log.filter((line) => line.startsWith("sky"))).toEqual([
      `sky ${JSON.stringify(view(3))}`,
    ]);

    engine.setSky(null);
    expect(second.log.at(-1)).toBe("sky null");
    engine.setTier(2);
    await settle();
    expect(
      nth(stubs.built, 2).log.filter((line) => line.startsWith("sky")),
    ).toEqual([]);
  });

  test("REQ-SND-03 setAudio sent before the runtime exists reaches it after the sky, each call replaces the last, and the latest levels reach a new runtime after a tier change", async () => {
    const stubs = stubRuntimes();
    const { engine } = mount({
      environment: facts(NO_WEBGPU),
      loadRuntime: stubs.loadRuntime,
    });
    const levels: [number, number, number] = [0.25, 0.5, 0.75];

    const sky = {
      at: 1,
      turn: 0,
      tilt: 0,
      horizon: null,
      reveal: [],
      trace: null,
    };

    engine.setAudio([0.1, 0.1, 0.1]);
    engine.setAudio(levels);
    // The engine keeps its own copy: the page may reuse its array.
    levels[0] = 1;
    engine.setSky(sky);
    engine.setStory("about", 0.5);
    void engine.start();
    await settle();

    const first = nth(stubs.built, 0);
    expect(first.log.slice(0, 3)).toEqual([
      "story about 0.5",
      `sky ${JSON.stringify(sky)}`,
      "audio [0.25,0.5,0.75]",
    ]);

    engine.setAudio([0, 1, 0]);
    expect(first.log.at(-1)).toBe("audio [0,1,0]");

    engine.setTier(2);
    await settle();
    const second = nth(stubs.built, 1);
    expect(second.log.filter((line) => line.startsWith("audio"))).toEqual([
      "audio [0,1,0]",
    ]);

    engine.setAudio(null);
    expect(second.log.at(-1)).toBe("audio null");
    engine.setTier(2);
    await settle();
    expect(
      nth(stubs.built, 2).log.filter((line) => line.startsWith("audio")),
    ).toEqual([]);
  });

  test("REQ-NAV-05 playEgg reaches the running field once and is never sent to a new runtime", async () => {
    const { engine, stubs, runtime } = await startTier2();
    runtime.frame();

    engine.playEgg("gg");
    expect(runtime.log.at(-1)).toBe("egg gg");
    engine.playEgg("flip");
    // The runtime decides whether an egg already plays; the engine passes
    // each one on to the field it has.
    expect(count(runtime.log, "egg flip")).toBe(1);

    engine.setTier(2);
    await settle();
    expect(
      nth(stubs.built, 1).log.filter((line) => line.startsWith("egg")),
    ).toEqual([]);
  });

  test("REQ-NAV-05 REQ-A11Y-03 playEgg is ignored before a tier is settled, on tier 3, while calm and while the field is paused", async () => {
    const stubs = stubRuntimes();
    const { engine } = mount({
      environment: facts(),
      loadRuntime: stubs.loadRuntime,
    });
    engine.playEgg("gg");
    void engine.start();
    await settle();
    // The probe runs unseen: nothing of the field is on screen yet.
    const probing = nth(stubs.built, 0);
    engine.playEgg("mark");
    await playProbe(probing, 10);
    expect(probing.log.filter((line) => line.startsWith("egg"))).toEqual([]);

    engine.setCalm(true);
    engine.playEgg("mark");
    engine.setCalm(false);
    setHidden(true);
    engine.playEgg("flip");
    setHidden(false);
    expect(probing.log.filter((line) => line.startsWith("egg"))).toEqual([]);

    engine.playEgg("flip");
    expect(probing.log.filter((line) => line.startsWith("egg"))).toEqual([
      "egg flip",
    ]);

    engine.setTier(3);
    await settle();
    engine.playEgg("gg");
    expect(stubs.built).toHaveLength(1);
    expect(probing.log.filter((line) => line.startsWith("egg"))).toEqual([
      "egg flip",
    ]);
  });

  test("REQ-FORM-05 ripple reaches the running field on tier 1 and on tier 2, once a call, and is never sent to a new runtime", async () => {
    const first = await startTier1();
    first.runtime.frame();
    first.engine.ripple();
    expect(count(first.runtime.log, "ripple")).toBe(1);

    const { engine, stubs, runtime } = await startTier2();
    runtime.frame();
    engine.ripple();
    // The runtime decides whether one already plays; the engine passes each
    // call on to the field it has.
    engine.ripple();
    expect(count(runtime.log, "ripple")).toBe(2);

    engine.setTier(2);
    await settle();
    expect(nth(stubs.built, 1).log).not.toContain("ripple");
  });

  test("REQ-FORM-05 REQ-A11Y-03 ripple is ignored before a tier is settled, on tier 3, while calm, while the field is paused and after dispose", async () => {
    const stubs = stubRuntimes();
    const { engine } = mount({
      environment: facts(),
      loadRuntime: stubs.loadRuntime,
    });
    engine.ripple();
    void engine.start();
    await settle();
    // The probe runs unseen: nothing of the field is on screen yet.
    const probing = nth(stubs.built, 0);
    engine.ripple();
    await playProbe(probing, 10);
    expect(probing.log).not.toContain("ripple");

    engine.setCalm(true);
    engine.ripple();
    engine.setCalm(false);
    setHidden(true);
    engine.ripple();
    setHidden(false);
    expect(probing.log).not.toContain("ripple");

    engine.ripple();
    expect(count(probing.log, "ripple")).toBe(1);

    engine.setTier(3);
    await settle();
    engine.ripple();
    expect(stubs.built).toHaveLength(1);
    expect(count(probing.log, "ripple")).toBe(1);

    const live = await startTier2();
    live.runtime.frame();
    await live.engine.dispose();
    live.engine.ripple();
    expect(live.runtime.log).not.toContain("ripple");
  });

  test("REQ-MOT-02 REQ-MOT-03 carry reaches the settled field on tier 1 and on tier 2, running or paused, each call as sent, and is never sent to a new runtime", async () => {
    const first = await startTier1();
    first.runtime.frame();
    first.engine.carry({ type: "scatter" });
    expect(
      first.runtime.log.filter((line) => line.startsWith("carry")),
    ).toEqual(["carry scatter"]);

    const { engine, stubs, runtime } = await startTier2();
    runtime.frame();
    engine.carry({
      type: "reform",
      title: { lines: [], font: "700 48px sans-serif" },
      picture: null,
    });
    // A paused field hears the gather the page sends as it shows the field
    // again, and plays it once it runs.
    setHidden(true);
    expect(runtime.running).toBe(false);
    engine.carry({ type: "gather" });
    setHidden(false);
    engine.carry(null);
    expect(runtime.log.filter((line) => line.startsWith("carry"))).toEqual([
      "carry reform",
      "carry gather",
      "carry null",
    ]);

    engine.setTier(2);
    await settle();
    expect(
      nth(stubs.built, 1).log.filter((line) => line.startsWith("carry")),
    ).toEqual([]);
  });

  test("REQ-MOT-03 REQ-A11Y-03 carry is dropped before a tier is settled, on tier 3, while calm and after dispose", async () => {
    const stubs = stubRuntimes();
    const { engine } = mount({
      environment: facts(),
      loadRuntime: stubs.loadRuntime,
    });
    engine.carry({ type: "scatter" });
    void engine.start();
    await settle();
    // The probe runs unseen: a carry then is dropped, not kept for later.
    const probing = nth(stubs.built, 0);
    engine.carry({ type: "gather" });
    await playProbe(probing, 10);
    const carries = () =>
      probing.log.filter((line) => line.startsWith("carry"));
    expect(carries()).toEqual([]);

    engine.setCalm(true);
    engine.carry({ type: "scatter" });
    engine.carry(null);
    engine.setCalm(false);
    expect(carries()).toEqual([]);

    engine.carry({ type: "scatter" });
    expect(carries()).toEqual(["carry scatter"]);

    engine.setTier(3);
    await settle();
    engine.carry({ type: "gather" });
    expect(stubs.built).toHaveLength(1);
    expect(carries()).toEqual(["carry scatter"]);

    const live = await startTier2();
    live.runtime.frame();
    await live.engine.dispose();
    live.engine.carry({ type: "scatter" });
    expect(live.runtime.log.some((line) => line.startsWith("carry"))).toBe(
      false,
    );
  });

  test("REQ-MOT-03 REQ-ENG-08 a runtime that throws on a carry is treated as lost, not thrown at the page", async () => {
    const { engine, events, runtime } = await startTier2();
    runtime.frame();
    runtime.carry = () => {
      throw new Error("the context is gone");
    };
    expect(() => engine.carry({ type: "scatter" })).not.toThrow();
    await settle();
    expect(events.at(-1)).toEqual({ type: "ready", tier: 3, particles: 0 });
  });

  test("REQ-FORM-05 REQ-ENG-08 a runtime that throws on the ripple is treated as lost, not thrown at the page", async () => {
    const { engine, events, runtime } = await startTier2();
    runtime.frame();
    runtime.ripple = () => {
      throw new Error("the context is gone");
    };
    expect(() => engine.ripple()).not.toThrow();
    await settle();
    expect(events.at(-1)).toEqual({ type: "ready", tier: 3, particles: 0 });
  });

  test("REQ-TIER-04 setTier(null) after a forced tier runs the decision table and the probe again, with the decision's own reason", async () => {
    const { engine, events, log, stubs } = await startWith({
      environment: facts(),
      forcedTier: 2,
    });
    expect(events).toEqual([{ type: "tierChosen", tier: 2, reason: "forced" }]);
    nth(stubs.built, 0).frame();

    engine.setTier(null);
    await settle();
    const probing = nth(stubs.built, 1);
    expect(nth(stubs.requests, 1).backend).toBe("webgpu");
    expect(log.at(-1)).toEqual({
      type: "probeStarted",
      durationMs: PROBE.durationMs,
    });
    expect(nth(stubs.built, 0).isDisposed).toBe(true);

    await playProbe(probing, 10);
    expect(events.slice(2)).toEqual([
      { type: "tierChosen", tier: 1, reason: "probe-pass" },
    ]);
  });

  test("REQ-TIER-04 setTier(null) from a forced tier 3 on a desktop without WebGPU settles on tier 2 with reason no-webgpu", async () => {
    const { engine, events, stubs } = await startWith({
      environment: facts(NO_WEBGPU),
      forcedTier: 3,
    });
    expect(stubs.loadRuntime).not.toHaveBeenCalled();

    engine.setTier(null);
    await settle();
    expect(events.slice(2)).toEqual([
      { type: "tierChosen", tier: 2, reason: "no-webgpu" },
    ]);
    expect(nth(stubs.requests, 0).backend).toBe("webgl2");
  });

  test("REQ-ENG-09 REQ-ENG-07 null sent after cards reaches the runtime, and a new runtime after it hears no cards at all", async () => {
    const { engine, stubs, runtime } = await startTier2();

    engine.setPasses([card("final", 0)]);
    engine.setPasses(null);
    expect(runtime.log.slice(-2)).toEqual([
      `passes ${JSON.stringify([card("final", 0)])}`,
      "passes null",
    ]);

    engine.setTier(2);
    await settle();
    expect(
      nth(stubs.built, 1).log.filter((line) => line.startsWith("passes")),
    ).toEqual([]);
  });

  test("REQ-ENG-09 REQ-TIER-01 the tier 1 probe hears no cards; the probed runtime hears the last ones when its tier is adopted", async () => {
    const started = await startWith({ environment: facts() });
    const runtime = nth(started.stubs.built, 0);

    started.engine.setPasses([card("velocity", 0)]);
    expect(runtime.log.some((line) => line.startsWith("passes"))).toBe(false);

    await playProbe(runtime, 10);
    expect(runtime.log.filter((line) => line.startsWith("passes"))).toEqual([
      `passes ${JSON.stringify([card("velocity", 0)])}`,
    ]);
  });

  test("REQ-ENG-09 REQ-ENG-07 setPasses after dispose reaches no runtime", async () => {
    const { engine, runtime } = await startTier2();
    await engine.dispose();
    const before = runtime.log.length;

    engine.setPasses([card("points", 0)]);

    expect(runtime.log).toHaveLength(before);
  });

  test("REQ-ENG-09 REQ-ENG-08 a setPasses that throws drops one tier and never reaches the caller", async () => {
    const { engine, events, runtime } = await startTier2();
    runtime.setPasses = () => {
      throw new Error("the cards broke");
    };

    expect(() => engine.setPasses([card("glow", 0)])).not.toThrow();
    await settle();

    expect(runtime.isDisposed).toBe(true);
    expect(events.slice(-2)).toEqual([
      { type: "tierChosen", tier: 3, reason: "device-lost" },
      { type: "ready", tier: 3, particles: 0 },
    ]);
  });

  test("REQ-ENG-03 REQ-ENG-08 a runtime call that throws drops one tier and never reaches the caller", async () => {
    const { engine, events, runtime, canvas } = await startTier2();
    runtime.setPointer = () => {
      throw new Error("the renderer broke");
    };

    expect(() => engine.setPointer(0, 0, true)).not.toThrow();
    await settle();

    expect(runtime.isDisposed).toBe(true);
    expect(events.slice(-2)).toEqual([
      { type: "tierChosen", tier: 3, reason: "device-lost" },
      { type: "ready", tier: 3, particles: 0 },
    ]);
    expect(canvas()).toBeNull();
  });

  test("REQ-ENG-08 start never rejects: an environment read that fails ends on tier 3", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const stubs = stubRuntimes();
    const { engine, events } = mount({
      environment: () => Promise.reject(new Error("no facts")),
      loadRuntime: stubs.loadRuntime,
    });

    await expect(engine.start()).resolves.toBeUndefined();

    expect(events).toEqual([
      { type: "tierChosen", tier: 3, reason: "no-backend" },
      { type: "ready", tier: 3, particles: 0 },
    ]);
    expect(stubs.loadRuntime).not.toHaveBeenCalled();
    // Outside production the console says what stopped the field.
    expect(errors.mock.calls).toEqual([
      [
        "engine: the field stopped on an error",
        expect.objectContaining({ message: "no facts" }),
      ],
    ]);
  });
});

describe("tier flow", () => {
  test("REQ-TIER-03 REQ-PERF-07 Save-Data gives tier 3 at once and never loads the runtime", async () => {
    const { events, stubs, canvas } = await startWith({
      environment: facts({ saveData: true }),
    });

    expect(events).toEqual([
      { type: "tierChosen", tier: 3, reason: "save-data" },
      { type: "ready", tier: 3, particles: 0 },
    ]);
    expect(stubs.loadRuntime).not.toHaveBeenCalled();
    expect(canvas()).toBeNull();
  });

  test("REQ-TIER-03 REQ-TIER-04 a forced tier 3 never loads the runtime", async () => {
    const { events, stubs, canvas } = await startWith({
      environment: facts(),
      forcedTier: 3,
    });

    expect(events).toEqual([
      { type: "tierChosen", tier: 3, reason: "forced" },
      { type: "ready", tier: 3, particles: 0 },
    ]);
    expect(stubs.loadRuntime).not.toHaveBeenCalled();
    expect(canvas()).toBeNull();
  });

  test("REQ-TIER-02 REQ-TIER-05 a coarse pointer takes the WebGL2 path with the phone count", async () => {
    const { events, stubs } = await startWith({
      environment: facts({ coarsePointer: true }),
    });

    const request = nth(stubs.requests, 0);
    expect(request.backend).toBe("webgl2");
    expect(request.particleCount).toEqual({
      webgpu: PARTICLES.tier1,
      webgl2: PARTICLES.tier2Phone,
    });
    expect(events).toEqual([{ type: "tierChosen", tier: 2, reason: "phone" }]);
  });

  test("REQ-TIER-01 REQ-TIER-05 no WebGPU takes the WebGL2 path with the desktop count", async () => {
    const { events, stubs, runtime } = await startTier2();

    const request = nth(stubs.requests, 0);
    expect(request.backend).toBe("webgl2");
    expect(request.particleCount).toEqual({
      webgpu: PARTICLES.tier1,
      webgl2: PARTICLES.tier2Desktop,
    });
    expect(runtime.running).toBe(true);
    expect(events).toEqual([
      { type: "tierChosen", tier: 2, reason: "no-webgpu" },
    ]);
  });

  test("REQ-TIER-05 the particle count option replaces both counts and the size the limits are checked for", async () => {
    const smallAdapter: Partial<Environment> = {
      adapter: {
        isFallbackAdapter: false,
        maxStorageBufferBindingSize: 80_000,
        maxBufferSize: 80_000,
      },
    };

    const plain = await startWith({ environment: facts(smallAdapter) });
    expect(plain.events).toEqual([
      { type: "tierChosen", tier: 2, reason: "adapter-limits" },
    ]);

    const small = await startWith({
      environment: facts(smallAdapter),
      particleCount: 5000,
    });
    const request = nth(small.stubs.requests, 0);
    expect(request.backend).toBe("webgpu");
    expect(request.particleCount).toEqual({ webgpu: 5000, webgl2: 5000 });
  });

  test("REQ-ENG-08 every runtime is asked for the halftone, and for the soft field when the options ask for it (?look=soft)", async () => {
    const plain = await startTier2();
    expect(nth(plain.stubs.requests, 0).look).toBe("halftone");

    const soft = await startTier2({ look: "soft" });
    expect(nth(soft.stubs.requests, 0).look).toBe("soft");

    // A rebuild after a loss asks for the same look.
    const lost = await startWith({ environment: facts(), look: "soft" }, [
      "webgpu",
    ]);
    await playProbe(nth(lost.stubs.built, 0), 10);
    nth(lost.stubs.built, 0).lose();
    await settle();
    expect(lost.stubs.requests.map((request) => request.look)).toEqual([
      "soft",
      "soft",
    ]);
  });

  test("REQ-ENG-03 REQ-ENG-09 ready says which look the live runtime draws, and none on the still", async () => {
    const soft = await startTier2({ look: "soft" });
    soft.runtime.frame();
    await settle();
    expect(soft.events.at(-1)).toEqual({
      type: "ready",
      tier: 2,
      particles: PARTICLES.tier2Desktop,
      look: "soft",
    });

    const still = await startWith({ environment: facts({ saveData: true }) });
    const ready = still.events.find((event) => event.type === "ready");
    expect(ready).toBeDefined();
    expect(ready !== undefined && "look" in ready).toBe(false);
  });

  test("REQ-ENG-03 ready carries the live runtime's own particle count: the count of the backend that came up, or the option's", async () => {
    // WebGPU asked for, WebGL2 live: the WebGL2 count.
    const fellBack = await startWith({ environment: facts() }, ["webgl2"]);
    nth(fellBack.stubs.built, 0).frame();
    await settle();
    expect(fellBack.events).toEqual([
      { type: "tierChosen", tier: 2, reason: "webgpu-init-fallback" },
      {
        type: "ready",
        tier: 2,
        particles: PARTICLES.tier2Desktop,
        look: "halftone",
      },
    ]);

    const counted = await startTier2({ particleCount: 5000 });
    counted.runtime.frame();
    await settle();
    expect(counted.events.at(-1)).toEqual({
      type: "ready",
      tier: 2,
      particles: 5000,
      look: "halftone",
    });

    // The phone count on a coarse pointer.
    const phone = await startWith({
      environment: facts({ coarsePointer: true }),
    });
    nth(phone.stubs.built, 0).frame();
    await settle();
    expect(phone.events.at(-1)).toEqual({
      type: "ready",
      tier: 2,
      particles: PARTICLES.tier2Phone,
      look: "halftone",
    });
  });

  test("REQ-TIER-01 a passing probe gives tier 1 on the canvas it ran on, shown and ready with tier 1's first frame", async () => {
    const { events, stubs, canvas } = await startWith({
      environment: facts(),
    });
    const runtime = nth(stubs.built, 0);
    const probeCanvas = canvas();

    expect(nth(stubs.requests, 0).backend).toBe("webgpu");
    expect(runtime.running).toBe(true);
    expect(probeCanvas?.style.visibility).toBe("hidden");
    expect(events).toEqual([]);

    await playProbe(runtime, 10);

    expect(events).toEqual([
      { type: "tierChosen", tier: 1, reason: "probe-pass" },
    ]);
    expect(stubs.requests).toHaveLength(1);
    expect(canvas()).toBe(probeCanvas);
    // The probe's last frame is still on the canvas, so it stays hidden.
    expect(probeCanvas?.style.visibility).toBe("hidden");
    expect(runtime.running).toBe(true);
    expect(runtime.isDisposed).toBe(false);

    runtime.frame();

    expect(probeCanvas?.style.visibility).toBe("");
    expect(events).toEqual([
      { type: "tierChosen", tier: 1, reason: "probe-pass" },
      {
        type: "ready",
        tier: 1,
        particles: PARTICLES.tier1,
        look: "halftone",
      },
    ]);
  });

  test("REQ-TIER-01 the probe measures the ambient field: the story and pointer reach its runtime only when its tier is adopted, and once", async () => {
    const stubs = stubRuntimes();
    const { engine, events, canvas } = mount({
      environment: facts(),
      loadRuntime: stubs.loadRuntime,
    });
    const stories = (log: readonly string[]) =>
      log.filter((line) => line.startsWith("story "));

    engine.setStory("hero", 0);
    engine.setPointer(0.5, -0.5, true);
    void engine.start();
    await settle();
    const runtime = nth(stubs.built, 0);

    expect(runtime.log).toEqual(["run"]);

    // A scroll during the probe is kept, not sent.
    engine.setStory("bloom", 0.2);
    engine.setPointer(-0.25, 0.25, true);
    await vi.advanceTimersByTimeAsync(PROBE.warmupMs);
    for (let index = 0; index < 30; index += 1) runtime.frame(10);
    expect(runtime.log).toEqual(["run"]);

    await vi.advanceTimersByTimeAsync(PROBE.durationMs - PROBE.warmupMs);
    await settle();

    expect(events).toEqual([
      { type: "tierChosen", tier: 1, reason: "probe-pass" },
    ]);
    expect(runtime.log).toEqual([
      "run",
      "story bloom 0.2",
      "pointer -0.25 0.25 true",
    ]);
    expect(canvas()?.style.visibility).toBe("hidden");

    runtime.frame();
    expect(canvas()?.style.visibility).toBe("");
    expect(stories(runtime.log)).toEqual(["story bloom 0.2"]);

    engine.setStory("bloom", 0.4);
    expect(stories(runtime.log)).toEqual([
      "story bloom 0.2",
      "story bloom 0.4",
    ]);
  });

  test("REQ-TIER-01 a slow probe's runtime never hears the story; the WebGL2 runtime after it hears it before it runs", async () => {
    const stubs = stubRuntimes();
    const { engine } = mount({
      environment: facts(),
      loadRuntime: stubs.loadRuntime,
    });

    engine.setStory("work", 0.4);
    void engine.start();
    await settle();
    const probed = nth(stubs.built, 0);
    await playProbe(probed, 40);

    // Paused for the check of the screen, and again as it is let go.
    expect(probed.log).toEqual(["run", "pause", "pause", "dispose"]);
    expect(nth(stubs.built, 1).log).toEqual(["story work 0.4", "run"]);
  });

  test("REQ-TIER-01 frames inside the warm-up are not counted", async () => {
    const { events, stubs } = await startWith({ environment: facts() });
    const runtime = nth(stubs.built, 0);

    for (let index = 0; index < 40; index += 1) runtime.frame(50);
    await vi.advanceTimersByTimeAsync(PROBE.warmupMs);
    for (let index = 0; index < PROBE.minFrames; index += 1) runtime.frame(10);
    await vi.advanceTimersByTimeAsync(PROBE.durationMs - PROBE.warmupMs);
    await settle();

    expect(nth(events, 0)).toEqual({
      type: "tierChosen",
      tier: 1,
      reason: "probe-pass",
    });
  });

  test("REQ-TIER-01 a slow probe gives tier 2 on a new canvas", async () => {
    const { events, stubs, host, canvas } = await startWith({
      environment: facts(),
    });
    const probed = nth(stubs.built, 0);
    const probeCanvas = canvas();

    await playProbe(probed, 40);

    expect(probed.isDisposed).toBe(true);
    expect(events).toEqual([
      { type: "tierChosen", tier: 2, reason: "probe-slow" },
    ]);
    const request = nth(stubs.requests, 1);
    expect(request.backend).toBe("webgl2");
    expect(request.particleCount.webgl2).toBe(PARTICLES.tier2Desktop);
    expect(host.querySelectorAll("canvas")).toHaveLength(1);
    expect(canvas()).not.toBe(probeCanvas);
    expect(canvas()).toBe(request.canvas);
    expect(canvas()?.style.visibility).toBe("");

    nth(stubs.built, 1).frame();
    expect(nth(events, 1)).toEqual({
      type: "ready",
      tier: 2,
      particles: PARTICLES.tier2Desktop,
      look: "halftone",
    });
  });

  test("REQ-TIER-01 a probe that draws too few frames gives tier 2 with probe-failed", async () => {
    const { events, stubs } = await startWith({ environment: facts() });

    await playProbe(nth(stubs.built, 0), 10, PROBE.minFrames - 1);

    expect(nth(stubs.built, 0).isDisposed).toBe(true);
    expect(events).toEqual([
      { type: "tierChosen", tier: 2, reason: "probe-failed" },
    ]);
  });

  test("REQ-TIER-03 a failed probe gives tier 3 only when WebGL2 fails too", async () => {
    const { events, stubs, canvas } = await startWith(
      { environment: facts() },
      ["webgpu", "reject"],
    );

    await playProbe(nth(stubs.built, 0), 10, 0);

    expect(stubs.requests.map((request) => request.backend)).toEqual([
      "webgpu",
      "webgl2",
    ]);
    expect(events).toEqual([
      { type: "tierChosen", tier: 3, reason: "no-backend" },
      { type: "ready", tier: 3, particles: 0 },
    ]);
    expect(canvas()).toBeNull();
  });

  test("REQ-ENG-08 WebGPU that falls back inside init is tier 2 on the same canvas, with no probe", async () => {
    const { events, stubs, canvas } = await startWith(
      { environment: facts() },
      ["webgl2"],
    );
    const runtime = nth(stubs.built, 0);
    const firstCanvas = canvas();

    expect(events).toEqual([
      { type: "tierChosen", tier: 2, reason: "webgpu-init-fallback" },
    ]);
    expect(firstCanvas?.style.visibility).toBe("");

    runtime.frame();
    await vi.advanceTimersByTimeAsync(PROBE.durationMs);

    expect(events.map((event) => event.type)).toEqual([
      "tierChosen",
      "ready",
      "frameRate",
      "frameRate",
    ]);
    expect(stubs.requests).toHaveLength(1);
    expect(canvas()).toBe(firstCanvas);
    expect(runtime.isDisposed).toBe(false);
  });

  test("REQ-TIER-03 REQ-ENG-08 no backend at all gives tier 3 with no-backend", async () => {
    const webgl2 = await startWith({ environment: facts(NO_WEBGPU) }, [
      "reject",
    ]);
    expect(webgl2.events).toEqual([
      { type: "tierChosen", tier: 3, reason: "no-backend" },
      { type: "ready", tier: 3, particles: 0 },
    ]);
    expect(webgl2.canvas()).toBeNull();

    const webgpu = await startWith({ environment: facts() }, [
      "reject",
      "reject",
    ]);
    expect(webgpu.stubs.requests.map((request) => request.backend)).toEqual([
      "webgpu",
      "webgl2",
    ]);
    expect(webgpu.events).toEqual([
      { type: "tierChosen", tier: 3, reason: "no-backend" },
      { type: "ready", tier: 3, particles: 0 },
    ]);
    expect(webgpu.canvas()).toBeNull();
  });

  test("REQ-ENG-08 outside production the console says why each renderer could not start", async () => {
    await startWith({ environment: facts() }, ["reject", "reject"]);

    expect(warnings.mock.calls).toEqual([
      [
        "engine: the webgpu renderer could not start",
        expect.objectContaining({ message: "no backend can start" }),
      ],
      [
        "engine: the webgl2 renderer could not start",
        expect.objectContaining({ message: "no backend can start" }),
      ],
    ]);
  });

  test("REQ-ENG-08 a field that starts says nothing on the console", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    await startTier1();

    expect(warnings).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
  });

  test("REQ-ENG-08 a production build stays quiet when no renderer can start", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});

    const { events } = await startWith({ environment: facts() }, [
      "reject",
      "reject",
    ]);

    expect(events).toEqual([
      { type: "tierChosen", tier: 3, reason: "no-backend" },
      { type: "ready", tier: 3, particles: 0 },
    ]);
    expect(warnings).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
  });

  test("REQ-ENG-08 a WebGPU runtime that cannot be built gives WebGL2 its own try on a new canvas", async () => {
    const { events, stubs, canvas } = await startWith(
      { environment: facts() },
      ["reject"],
    );

    expect(stubs.requests.map((request) => request.backend)).toEqual([
      "webgpu",
      "webgl2",
    ]);
    expect(nth(stubs.requests, 1).canvas).not.toBe(
      nth(stubs.requests, 0).canvas,
    );
    expect(canvas()).toBe(nth(stubs.requests, 1).canvas);
    expect(events).toEqual([
      { type: "tierChosen", tier: 2, reason: "webgpu-init-fallback" },
    ]);

    nth(stubs.built, 0).frame();
    expect(events.at(-1)).toEqual({
      type: "ready",
      tier: 2,
      particles: PARTICLES.tier2Desktop,
      look: "halftone",
    });
  });

  test("REQ-ENG-03 REQ-TIER-04 a tier forced from a tier 3 tierChosen listener still gets its own ready", async () => {
    const stubs = stubRuntimes();
    const { engine, events } = mount({
      environment: facts({ saveData: true }),
      loadRuntime: stubs.loadRuntime,
    });
    let forced = false;
    engine.on((event) => {
      if (event.type === "tierChosen" && event.tier === 3 && !forced) {
        forced = true;
        engine.setTier(2);
      }
    });

    void engine.start();
    await settle();
    nth(stubs.built, 0).frame();

    expect(events).toEqual([
      { type: "tierChosen", tier: 3, reason: "save-data" },
      { type: "tierChosen", tier: 2, reason: "forced" },
      {
        type: "ready",
        tier: 2,
        particles: PARTICLES.tier2Desktop,
        look: "halftone",
      },
    ]);
  });

  test("REQ-TIER-03 a runtime chunk that fails to load gives tier 3 with no-backend", async () => {
    const { engine, events, canvas } = mount({
      environment: facts(NO_WEBGPU),
      loadRuntime: () => Promise.reject(new Error("chunk failed")),
    });

    await engine.start();

    expect(events).toEqual([
      { type: "tierChosen", tier: 3, reason: "no-backend" },
      { type: "ready", tier: 3, particles: 0 },
    ]);
    expect(canvas()).toBeNull();
  });

  test("REQ-TIER-04 a forced tier 1 skips the decision table and the probe", async () => {
    const { events, stubs } = await startWith({
      environment: facts({ coarsePointer: true }),
      forcedTier: 1,
    });
    const runtime = nth(stubs.built, 0);

    expect(nth(stubs.requests, 0).backend).toBe("webgpu");
    expect(events).toEqual([{ type: "tierChosen", tier: 1, reason: "forced" }]);

    runtime.frame();
    expect(nth(events, 1)).toEqual({
      type: "ready",
      tier: 1,
      particles: PARTICLES.tier1,
      look: "halftone",
    });
  });

  test("REQ-TIER-04 a forced tier 1 that comes back on WebGL2 is tier 2 with webgpu-init-fallback", async () => {
    const { events } = await startWith(
      { environment: facts(), forcedTier: 1 },
      ["webgl2"],
    );

    expect(events).toEqual([
      { type: "tierChosen", tier: 2, reason: "webgpu-init-fallback" },
    ]);
  });

  test("REQ-TIER-04 a forced tier 2 takes the WebGL2 path on a device that could probe", async () => {
    const { events, stubs } = await startWith({
      environment: facts(),
      forcedTier: 2,
    });

    expect(nth(stubs.requests, 0).backend).toBe("webgl2");
    expect(events).toEqual([{ type: "tierChosen", tier: 2, reason: "forced" }]);
  });

  test("REQ-TIER-01 the probe waits while the document is hidden", async () => {
    documentHidden = true;
    const { events, stubs } = await startWith({ environment: facts() });
    const runtime = nth(stubs.built, 0);

    expect(runtime.running).toBe(false);
    await vi.advanceTimersByTimeAsync(PROBE.durationMs * 3);
    expect(events).toEqual([]);

    setHidden(false);
    expect(runtime.running).toBe(true);
    await playProbe(runtime, 10);

    expect(nth(events, 0)).toEqual({
      type: "tierChosen",
      tier: 1,
      reason: "probe-pass",
    });
  });

  test("REQ-TIER-01 a probe cut short by a hidden document starts again from nothing", async () => {
    const { events, stubs } = await startWith({ environment: facts() });
    const runtime = nth(stubs.built, 0);

    await vi.advanceTimersByTimeAsync(PROBE.warmupMs);
    for (let index = 0; index < 30; index += 1) runtime.frame(40);
    await vi.advanceTimersByTimeAsync(PROBE.durationMs - PROBE.warmupMs - 1);
    setHidden(true);
    expect(runtime.running).toBe(false);

    await vi.advanceTimersByTimeAsync(PROBE.durationMs * 3);
    expect(events).toEqual([]);

    setHidden(false);
    await playProbe(runtime, 10);

    expect(nth(events, 0)).toEqual({
      type: "tierChosen",
      tier: 1,
      reason: "probe-pass",
    });
  });

  test("REQ-TIER-01 the probe waits while the host is out of view", async () => {
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    const stubs = stubRuntimes();
    const { engine, events } = mount({
      environment: facts(),
      loadRuntime: stubs.loadRuntime,
    });
    void engine.start();
    nth(FakeObserver.instances, 0).report(false);
    await settle();
    const runtime = nth(stubs.built, 0);

    expect(runtime.running).toBe(false);
    await vi.advanceTimersByTimeAsync(PROBE.durationMs * 3);
    expect(events).toEqual([]);

    nth(FakeObserver.instances, 0).report(true);
    await playProbe(runtime, 10);

    expect(nth(events, 0)).toEqual({
      type: "tierChosen",
      tier: 1,
      reason: "probe-pass",
    });
  });

  test("REQ-TIER-04 setTier disposes the runtime and runs the flow again with that tier forced", async () => {
    const { engine, events, stubs, runtime, canvas } = await startTier2();
    runtime.frame();
    const firstCanvas = canvas();

    engine.setTier(1);
    await settle();

    expect(runtime.isDisposed).toBe(true);
    expect(nth(stubs.requests, 1).backend).toBe("webgpu");
    expect(canvas()).not.toBe(firstCanvas);
    expect(canvas()).toBe(nth(stubs.requests, 1).canvas);
    expect(events.slice(2)).toEqual([
      { type: "tierChosen", tier: 1, reason: "forced" },
    ]);
    nth(stubs.built, 1).frame();
    expect(events.slice(3)).toEqual([
      {
        type: "ready",
        tier: 1,
        particles: PARTICLES.tier1,
        look: "halftone",
      },
    ]);

    engine.setTier(3);
    await settle();

    expect(nth(stubs.built, 1).isDisposed).toBe(true);
    expect(canvas()).toBeNull();
    expect(events.slice(4)).toEqual([
      { type: "tierChosen", tier: 3, reason: "forced" },
      { type: "ready", tier: 3, particles: 0 },
    ]);
    expect(stubs.requests).toHaveLength(2);
  });

  test("REQ-TIER-04 setTier from tier 3 loads the runtime for the first time", async () => {
    const { engine, events, stubs, canvas } = await startWith({
      environment: facts({ saveData: true }),
    });
    expect(stubs.loadRuntime).not.toHaveBeenCalled();

    engine.setTier(2);
    await settle();

    expect(stubs.loadRuntime).toHaveBeenCalledTimes(1);
    expect(canvas()).not.toBeNull();
    expect(events.slice(2)).toEqual([
      { type: "tierChosen", tier: 2, reason: "forced" },
    ]);
  });

  test("REQ-TIER-04 setTier before start is remembered and starts nothing", async () => {
    const stubs = stubRuntimes();
    const { engine, events } = mount({
      environment: facts(),
      loadRuntime: stubs.loadRuntime,
    });

    engine.setTier(3);
    await settle();
    expect(events).toEqual([]);

    await engine.start();
    expect(events).toEqual([
      { type: "tierChosen", tier: 3, reason: "forced" },
      { type: "ready", tier: 3, particles: 0 },
    ]);
    expect(stubs.loadRuntime).not.toHaveBeenCalled();
  });

  test("REQ-TIER-04 a newer setTier wins over a runtime that resolves late", async () => {
    const stubs = stubRuntimes();
    const gate = deferred<void>();
    const slowFactory: RuntimeFactory = async (options) => {
      await gate.promise;
      return stubs.factory(options);
    };
    const { engine, events, canvas } = mount({
      environment: facts(NO_WEBGPU),
      loadRuntime: () => Promise.resolve(slowFactory),
    });
    void engine.start();
    await settle();

    engine.setTier(3);
    await settle();
    gate.resolve();
    await settle();

    const late = nth(stubs.built, 0);
    expect(late.isDisposed).toBe(true);
    expect(late.log).not.toContain("run");
    expect(events).toEqual([
      { type: "tierChosen", tier: 3, reason: "forced" },
      { type: "ready", tier: 3, particles: 0 },
    ]);
    expect(canvas()).toBeNull();
  });
});

describe("pausing and teardown", () => {
  test("REQ-ENG-07 the field pauses in a hidden document and resumes after", async () => {
    const { runtime } = await startTier2();
    expect(runtime.running).toBe(true);

    setHidden(true);
    expect(runtime.running).toBe(false);

    setHidden(false);
    expect(runtime.running).toBe(true);
    expect(runtime.log).toEqual(["run", "pause", "run"]);
  });

  test("REQ-ENG-07 the field pauses when the host leaves the viewport and resumes after", async () => {
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    const { host, runtime } = await startTier2();
    const observer = nth(FakeObserver.instances, 0);

    expect(FakeObserver.instances).toHaveLength(1);
    expect(observer.observed).toEqual([host]);
    expect(runtime.running).toBe(true);

    observer.report(false);
    expect(runtime.running).toBe(false);

    setHidden(true);
    setHidden(false);
    expect(runtime.running).toBe(false);

    observer.report(true);
    expect(runtime.running).toBe(true);
    expect(runtime.log).toEqual(["run", "pause", "run"]);
  });

  test("REQ-ENG-07 without IntersectionObserver the host counts as in view", async () => {
    expect(typeof IntersectionObserver).toBe("undefined");

    const { runtime } = await startTier2();

    expect(runtime.running).toBe(true);
  });

  test("REQ-ENG-07 REQ-A11Y-04 calm pauses the field and draws one still", async () => {
    const { engine, runtime } = await startTier2();
    runtime.frame();

    engine.setCalm(true);
    engine.setCalm(true);
    expect(runtime.running).toBe(false);
    expect(runtime.log).toEqual(["run", "pause", "drawStill"]);

    setHidden(true);
    setHidden(false);
    expect(runtime.running).toBe(false);
    expect(count(runtime.log, "drawStill")).toBe(1);

    engine.setCalm(false);
    expect(runtime.running).toBe(true);
  });

  test("REQ-ENG-07 REQ-A11Y-03 an engine that starts calm never runs the chosen field and is ready after its still", async () => {
    const { events, runtime } = await startTier2({ calm: true });

    expect(runtime.log).toEqual(["drawStill"]);
    expect(events).toEqual([
      { type: "tierChosen", tier: 2, reason: "no-webgpu" },
      {
        type: "ready",
        tier: 2,
        particles: PARTICLES.tier2Desktop,
        look: "halftone",
      },
    ]);

    await vi.advanceTimersByTimeAsync(FRAME_RATE_INTERVAL_MS * 2);
    expect(events).toHaveLength(2);
  });

  test("REQ-ENG-07 REQ-TIER-01 calm still lets the unseen probe run, then freezes tier 1", async () => {
    const { events, runtime } = await startTier1({ calm: true });

    expect(runtime.log).toEqual(["run", "pause", "drawStill"]);
    expect(events).toEqual([
      { type: "tierChosen", tier: 1, reason: "probe-pass" },
      {
        type: "ready",
        tier: 1,
        particles: PARTICLES.tier1,
        look: "halftone",
      },
    ]);
  });

  test("REQ-ENG-07 dispose awaits the runtime's dispose and removes the canvas and every listener", async () => {
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    const added = vi.spyOn(document, "addEventListener");
    const removed = vi.spyOn(document, "removeEventListener");
    const { engine, runtime, canvas } = await startTier2();
    const gate = deferred<void>();
    runtime.dispose = () => {
      runtime.log.push("dispose");
      return gate.promise;
    };

    let done = false;
    const disposal = engine.dispose().then(() => {
      done = true;
    });
    await settle();

    expect(runtime.log.slice(-2)).toEqual(["pause", "dispose"]);
    expect(done).toBe(false);

    gate.resolve();
    await disposal;

    expect(done).toBe(true);
    expect(canvas()).toBeNull();
    expect(nth(FakeObserver.instances, 0).disconnected).toBe(true);
    const listened = added.mock.calls.filter(
      ([type]) => type === "visibilitychange",
    );
    const unlistened = removed.mock.calls.filter(
      ([type]) => type === "visibilitychange",
    );
    expect(listened).toHaveLength(1);
    expect(unlistened).toHaveLength(1);
    expect(nth(unlistened, 0)[1]).toBe(nth(listened, 0)[1]);
    expect(vi.getTimerCount()).toBe(0);

    const logged = runtime.log.length;
    setHidden(true);
    setHidden(false);
    nth(FakeObserver.instances, 0).report(false);
    expect(runtime.log).toHaveLength(logged);
  });

  test("REQ-ENG-07 dispose twice disposes the runtime once", async () => {
    const { engine, runtime } = await startTier2();

    const first = engine.dispose();
    const second = engine.dispose();
    await Promise.all([first, second]);
    await engine.dispose();

    expect(second).toBe(first);
    expect(count(runtime.log, "dispose")).toBe(1);
  });

  test("REQ-ENG-07 dispose during start disposes the runtime that resolves late and lets start resolve", async () => {
    const stubs = stubRuntimes();
    const gate = deferred<void>();
    const slowFactory: RuntimeFactory = async (options) => {
      await gate.promise;
      return stubs.factory(options);
    };
    const { engine, events, canvas } = mount({
      environment: facts(NO_WEBGPU),
      loadRuntime: () => Promise.resolve(slowFactory),
    });
    const started = engine.start();
    await settle();
    expect(canvas()).not.toBeNull();

    const disposal = engine.dispose();
    expect(canvas()).toBeNull();
    await started;

    gate.resolve();
    await disposal;

    const late = nth(stubs.built, 0);
    expect(late.isDisposed).toBe(true);
    expect(late.log).not.toContain("run");
    expect(events).toEqual([]);
    expect(canvas()).toBeNull();
  });

  test("REQ-ENG-07 dispose during the probe stops its timer and sends nothing", async () => {
    const { engine, events, stubs, canvas } = await startWith({
      environment: facts(),
    });
    const runtime = nth(stubs.built, 0);
    expect(vi.getTimerCount()).toBe(1);

    await engine.dispose();
    await vi.advanceTimersByTimeAsync(PROBE.durationMs * 2);

    expect(vi.getTimerCount()).toBe(0);
    expect(runtime.isDisposed).toBe(true);
    expect(stubs.requests).toHaveLength(1);
    expect(events).toEqual([]);
    expect(canvas()).toBeNull();
  });
});

describe("the check of the screen after a slow probe", () => {
  // A field that takes 34 ms on a screen of 33 ms.
  const FIELD_MS = 34;
  const SCREEN_MS = 33;

  test("REQ-TIER-01 a slow field on a screen as slow keeps tier 1, on the canvas the probe ran on, hidden until tier 1 has drawn", async () => {
    holdScreen(SCREEN_MS);
    const { engine, events, log, stubs, canvas } = await startWith({
      environment: facts(),
    });
    engine.setStory("bloom", 0.4);
    const runtime = nth(stubs.built, 0);
    const probeCanvas = canvas();

    await playWindow(runtime, FIELD_MS);

    // The field waits, unseen, while the screen alone is timed.
    expect(runtime.running).toBe(false);
    expect(events).toEqual([]);
    expect(probeCanvas?.style.visibility).toBe("hidden");

    await playScreenCheck();

    expect(events).toEqual([
      { type: "tierChosen", tier: 1, reason: "probe-pass" },
    ]);
    expect(stubs.requests).toHaveLength(1);
    expect(runtime.isDisposed).toBe(false);
    expect(runtime.running).toBe(true);
    expect(runtime.log).toEqual(["run", "pause", "story bloom 0.4", "run"]);
    expect(canvas()).toBe(probeCanvas);
    expect(probeCanvas?.style.visibility).toBe("hidden");

    runtime.frame(FIELD_MS);

    expect(probeCanvas?.style.visibility).toBe("");
    expect(events.map((event) => event.type)).toEqual(["tierChosen", "ready"]);
    // The loader's test step hears one window, never a second for the check.
    expect(log.map((event) => event.type)).toEqual([
      "rendererStarted",
      "probeStarted",
      "tierChosen",
      "ready",
    ]);
  });

  test("REQ-TIER-01 a field slower than the slow screen is still too slow, and gives tier 2", async () => {
    holdScreen(SCREEN_MS);
    const { events, stubs } = await startWith({ environment: facts() });

    await playProbe(nth(stubs.built, 0), 2 * SCREEN_MS);

    expect(events).toEqual([
      { type: "tierChosen", tier: 2, reason: "probe-slow" },
    ]);
    expect(nth(stubs.built, 0).isDisposed).toBe(true);
  });

  test("REQ-TIER-01 a slow field on a quick screen gives tier 2 half a second after its window", async () => {
    const { events, stubs } = await startWith({ environment: facts() });

    await playWindow(nth(stubs.built, 0), FIELD_MS);
    await vi.advanceTimersByTimeAsync(SCREEN_CHECK.durationMs - 1);
    expect(events).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    await settle();

    expect(events).toEqual([
      { type: "tierChosen", tier: 2, reason: "probe-slow" },
    ]);
  });

  test("REQ-TIER-01 a pass and a failed probe are not checked: the tier comes with the end of the window", async () => {
    for (const [frames, reason] of [
      [30, "probe-pass"],
      [PROBE.minFrames - 1, "probe-failed"],
    ] as const) {
      const { events, stubs } = await startWith({ environment: facts() });
      const frameSpy = vi.spyOn(globalThis, "requestAnimationFrame");

      await playWindow(nth(stubs.built, 0), 10, frames);

      expect(nth(events, 0)).toMatchObject({ type: "tierChosen", reason });
      expect(frameSpy).not.toHaveBeenCalled();
      frameSpy.mockRestore();
    }
  });

  test("REQ-TIER-01 the first frames after the field stops are not counted", async () => {
    // The field's last work is still being shown when the check begins: two
    // frames of 48 ms inside the warm-up. After it six quick frames and five
    // slow ones, so the two would tip the median if they counted.
    const waits = [1, 48, 48, 16, 60, 16, 60, 16, 60, 16, 60, 16, 60, 16];
    let shown = 0;
    vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => {
      const wait = waits[shown] ?? 48;
      shown += 1;
      return setTimeout(() => run(performance.now()), wait);
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
    const { events, stubs } = await startWith({ environment: facts() });

    await playProbe(nth(stubs.built, 0), 48);

    expect(events).toEqual([
      { type: "tierChosen", tier: 2, reason: "probe-slow" },
    ]);
  });

  test("REQ-TIER-01 REQ-LOAD-01 a tab hidden during the check times the screen again once shown, and never the field, with no second probeStarted", async () => {
    holdScreen(SCREEN_MS);
    const { events, log, stubs } = await startWith({ environment: facts() });
    const runtime = nth(stubs.built, 0);
    await playWindow(runtime, FIELD_MS);

    await vi.advanceTimersByTimeAsync(SCREEN_CHECK.durationMs - 1);
    setHidden(true);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(PROBE.durationMs * 3);
    expect(events).toEqual([]);

    setHidden(false);
    expect(runtime.running).toBe(false);
    await vi.advanceTimersByTimeAsync(SCREEN_CHECK.durationMs - 1);
    expect(events).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    await settle();

    expect(events).toEqual([
      { type: "tierChosen", tier: 1, reason: "probe-pass" },
    ]);
    expect(log.filter((event) => event.type === "probeStarted")).toHaveLength(
      1,
    );
  });

  test("REQ-TIER-01 the check waits while the host is out of view, as on another page", async () => {
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    holdScreen(SCREEN_MS);
    const { events, stubs } = await startWith({ environment: facts() });
    const runtime = nth(stubs.built, 0);
    await playWindow(runtime, FIELD_MS);

    nth(FakeObserver.instances, 0).report(false);
    await vi.advanceTimersByTimeAsync(PROBE.durationMs * 3);
    expect(events).toEqual([]);

    nth(FakeObserver.instances, 0).report(true);
    await playScreenCheck();

    expect(events).toEqual([
      { type: "tierChosen", tier: 1, reason: "probe-pass" },
    ]);
  });

  test("REQ-TIER-01 REQ-A11Y-03 calm turned on during the check lets it end, then freezes tier 1", async () => {
    holdScreen(SCREEN_MS);
    const { engine, events, stubs } = await startWith({ environment: facts() });
    const runtime = nth(stubs.built, 0);
    await playWindow(runtime, FIELD_MS);

    engine.setCalm(true);
    await playScreenCheck();

    expect(runtime.running).toBe(false);
    expect(runtime.log).toEqual(["run", "pause", "drawStill"]);
    expect(events.map((event) => event.type)).toEqual(["tierChosen", "ready"]);
  });

  test("REQ-ENG-07 dispose during the check stops its timer and its frames, and sends nothing", async () => {
    const { engine, events, stubs, canvas } = await startWith({
      environment: facts(),
    });
    await playWindow(nth(stubs.built, 0), FIELD_MS);
    expect(vi.getTimerCount()).toBe(2);

    await engine.dispose();

    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(PROBE.durationMs * 2);
    expect(nth(stubs.built, 0).isDisposed).toBe(true);
    expect(stubs.requests).toHaveLength(1);
    expect(events).toEqual([]);
    expect(canvas()).toBeNull();
  });

  test("REQ-TIER-04 a tier forced during the check ends it, and a forced tier is never checked", async () => {
    const { engine, events, stubs } = await startWith({ environment: facts() });
    await playWindow(nth(stubs.built, 0), FIELD_MS);

    engine.setTier(1);
    await settle();
    await playScreenCheck();

    expect(nth(stubs.built, 0).isDisposed).toBe(true);
    expect(events).toEqual([{ type: "tierChosen", tier: 1, reason: "forced" }]);
    expect(nth(stubs.built, 1).log).toEqual(["run"]);
  });

  test("REQ-ENG-08 a device lost during the check gives tier 2 with device-lost, and no verdict after it", async () => {
    holdScreen(SCREEN_MS);
    const { events, stubs } = await startWith({ environment: facts() });
    const runtime = nth(stubs.built, 0);
    await playWindow(runtime, FIELD_MS);

    runtime.lose();
    await settle();
    await playScreenCheck();

    expect(events).toEqual([
      { type: "tierChosen", tier: 2, reason: "device-lost" },
    ]);
    expect(runtime.isDisposed).toBe(true);
  });
});

describe("lost device", () => {
  test("REQ-ENG-08 a device lost on tier 1 gives one rebuild as tier 2 on a new canvas, then tier 3", async () => {
    const { events, stubs, runtime, host, canvas } = await startTier1();
    const firstCanvas = canvas();
    events.length = 0;

    runtime.lose();
    await settle();

    expect(runtime.isDisposed).toBe(true);
    expect(stubs.requests.map((request) => request.backend)).toEqual([
      "webgpu",
      "webgl2",
    ]);
    expect(host.querySelectorAll("canvas")).toHaveLength(1);
    expect(canvas()).not.toBe(firstCanvas);
    expect(canvas()).toBe(nth(stubs.requests, 1).canvas);
    expect(events).toEqual([
      { type: "tierChosen", tier: 2, reason: "device-lost" },
    ]);

    const rebuilt = nth(stubs.built, 1);
    rebuilt.frame();
    expect(nth(events, 1)).toEqual({
      type: "ready",
      tier: 2,
      particles: PARTICLES.tier2Desktop,
      look: "halftone",
    });

    rebuilt.lose();
    await settle();

    expect(rebuilt.isDisposed).toBe(true);
    expect(stubs.requests).toHaveLength(2);
    expect(canvas()).toBeNull();
    expect(events.slice(2)).toEqual([
      { type: "tierChosen", tier: 3, reason: "device-lost" },
      { type: "ready", tier: 3, particles: 0 },
    ]);
  });

  test("REQ-ENG-08 a context lost on tier 2 gives tier 3 and removes the canvas", async () => {
    const { events, stubs, runtime, canvas } = await startTier2();
    runtime.frame();

    runtime.lose();
    await settle();

    expect(runtime.isDisposed).toBe(true);
    expect(stubs.requests).toHaveLength(1);
    expect(canvas()).toBeNull();
    expect(events.slice(2)).toEqual([
      { type: "tierChosen", tier: 3, reason: "device-lost" },
      { type: "ready", tier: 3, particles: 0 },
    ]);
  });

  test("REQ-ENG-08 a device lost during the probe gives tier 2 with device-lost", async () => {
    const { events, stubs } = await startWith({ environment: facts() });

    nth(stubs.built, 0).lose();
    await settle();
    await vi.advanceTimersByTimeAsync(PROBE.durationMs);

    expect(events.filter((event) => event.type === "tierChosen")).toEqual([
      { type: "tierChosen", tier: 2, reason: "device-lost" },
    ]);
    expect(nth(stubs.built, 0).isDisposed).toBe(true);
  });

  test("REQ-ENG-08 a device lost on tier 1 gives tier 3 when WebGL2 cannot start", async () => {
    const { events, stubs, canvas } = await startWith(
      { environment: facts(), forcedTier: 1 },
      ["webgpu", "reject"],
    );
    events.length = 0;

    nth(stubs.built, 0).lose();
    await settle();

    expect(events).toEqual([
      { type: "tierChosen", tier: 3, reason: "no-backend" },
      { type: "ready", tier: 3, particles: 0 },
    ]);
    expect(canvas()).toBeNull();
  });

  test("REQ-ENG-08 a device lost before the runtime is handed over gives tier 2 on a new canvas", async () => {
    const stubs = stubRuntimes();
    const factory: RuntimeFactory = (options) => {
      const isFirst = stubs.requests.length === 0;
      const pending = stubs.factory(options);
      if (isFirst) options.onLost("lost while it was built");
      return pending;
    };
    const { engine, events, host, canvas } = mount({
      environment: facts(),
      loadRuntime: () => Promise.resolve(factory),
    });

    void engine.start();
    await settle();

    expect(nth(stubs.built, 0).isDisposed).toBe(true);
    expect(stubs.requests.map((request) => request.backend)).toEqual([
      "webgpu",
      "webgl2",
    ]);
    expect(nth(stubs.requests, 1).canvas).not.toBe(
      nth(stubs.requests, 0).canvas,
    );
    expect(host.querySelectorAll("canvas")).toHaveLength(1);
    expect(canvas()).toBe(nth(stubs.requests, 1).canvas);
    expect(nth(stubs.built, 1).isDisposed).toBe(false);
    expect(events).toEqual([
      { type: "tierChosen", tier: 2, reason: "webgpu-init-fallback" },
    ]);
  });

  test("REQ-ENG-08 a runtime that throws when its adopted tier is handed the story drops one tier with device-lost", async () => {
    const stubs = stubRuntimes();
    const factory: RuntimeFactory = async (options) => {
      const runtime = await stubs.factory(options);
      runtime.setStory = () => {
        throw new Error("the renderer broke");
      };
      return runtime;
    };
    const { engine, events, canvas } = mount({
      environment: facts(NO_WEBGPU),
      loadRuntime: () => Promise.resolve(factory),
    });

    engine.setStory("hero", 0);
    await engine.start();

    expect(nth(stubs.built, 0).isDisposed).toBe(true);
    expect(nth(stubs.built, 0).log).not.toContain("run");
    expect(events).toEqual([
      { type: "tierChosen", tier: 3, reason: "device-lost" },
      { type: "ready", tier: 3, particles: 0 },
    ]);
    expect(canvas()).toBeNull();
  });

  test("REQ-ENG-08 a loss reported by a runtime that was already replaced is ignored", async () => {
    const { events, stubs } = await startWith({ environment: facts() });
    const probed = nth(stubs.built, 0);
    await playProbe(probed, 40);
    const before = events.length;

    probed.lose();
    probed.frame();
    await settle();

    expect(events).toHaveLength(before);
    expect(stubs.requests).toHaveLength(2);
    expect(nth(stubs.built, 1).isDisposed).toBe(false);
  });
});

describe("frame rate", () => {
  const rates = (events: readonly EngineEvent[]) =>
    events.flatMap((event) => (event.type === "frameRate" ? [event.fps] : []));

  test("REQ-ENG-03 frameRate goes out once per interval with the frames drawn in it", async () => {
    const { events, runtime } = await startTier2();

    for (let index = 0; index < 60; index += 1) runtime.frame();
    await vi.advanceTimersByTimeAsync(FRAME_RATE_INTERVAL_MS);
    for (let index = 0; index < 30; index += 1) runtime.frame();
    await vi.advanceTimersByTimeAsync(FRAME_RATE_INTERVAL_MS);
    await vi.advanceTimersByTimeAsync(FRAME_RATE_INTERVAL_MS);

    expect(rates(events)).toEqual([60, 30, 0]);
  });

  test("REQ-ENG-03 REQ-TIER-01 frameRate is silent during the probe and starts after it", async () => {
    const { events, stubs } = await startWith({ environment: facts() });
    const runtime = nth(stubs.built, 0);

    await playProbe(runtime, 10);
    expect(rates(events)).toEqual([]);

    for (let index = 0; index < 120; index += 1) runtime.frame();
    await vi.advanceTimersByTimeAsync(FRAME_RATE_INTERVAL_MS);
    expect(rates(events)).toEqual([120]);
  });

  test("REQ-ENG-03 REQ-ENG-07 frameRate is silent while the field is paused", async () => {
    const { engine, events, runtime } = await startTier2();
    for (let index = 0; index < 20; index += 1) runtime.frame();
    await vi.advanceTimersByTimeAsync(FRAME_RATE_INTERVAL_MS / 2);

    setHidden(true);
    await vi.advanceTimersByTimeAsync(FRAME_RATE_INTERVAL_MS * 3);
    expect(rates(events)).toEqual([]);

    setHidden(false);
    for (let index = 0; index < 30; index += 1) runtime.frame();
    await vi.advanceTimersByTimeAsync(FRAME_RATE_INTERVAL_MS);
    expect(rates(events)).toEqual([30]);

    engine.setCalm(true);
    await vi.advanceTimersByTimeAsync(FRAME_RATE_INTERVAL_MS * 3);
    expect(rates(events)).toEqual([30]);
  });
});

describe("the canvas", () => {
  test("REQ-ENG-01 the engine puts one canvas in the host, styled to fill it", async () => {
    const { host, stubs, canvas } = await startTier2();
    const element = canvas();

    expect(host.children).toHaveLength(1);
    expect(host.firstElementChild).toBe(element);
    expect(element?.style.display).toBe("block");
    expect(element?.style.width).toBe("100%");
    expect(element?.style.height).toBe("100%");
    expect(nth(stubs.requests, 0).canvas).toBe(element);
  });

  test("REQ-ENG-01 the canvas element is kept through pause, resume, calm and a second start", async () => {
    const { engine, host, stubs, runtime, canvas } = await startTier2();
    const element = canvas();
    runtime.frame();

    setHidden(true);
    setHidden(false);
    engine.setCalm(true);
    engine.setCalm(false);
    engine.setStory("bloom", 0.5);
    await engine.start();
    await settle();

    expect(canvas()).toBe(element);
    expect(host.children).toHaveLength(1);
    expect(stubs.requests).toHaveLength(1);
    expect(runtime.isDisposed).toBe(false);
  });

  test("REQ-ENG-01 only the engine's canvas is touched: other children of the host stay", async () => {
    const stubs = stubRuntimes();
    const { engine, host } = mount({
      environment: facts(NO_WEBGPU),
      loadRuntime: stubs.loadRuntime,
    });
    const neighbour = document.createElement("span");
    host.append(neighbour);

    void engine.start();
    await settle();
    engine.setTier(1);
    await settle();
    await engine.dispose();

    expect([...host.children]).toEqual([neighbour]);
  });
});

describe("loading signals", () => {
  const started = (backend: Backend): EngineEvent => ({
    type: "rendererStarted",
    backend,
  });
  const PROBING: EngineEvent = {
    type: "probeStarted",
    durationMs: PROBE.durationMs,
  };
  const still = (reason: TierReason): EngineEvent[] => [
    { type: "tierChosen", tier: 3, reason },
    { type: "ready", tier: 3, particles: 0 },
  ];
  const ready = (tier: 1 | 2): EngineEvent => ({
    type: "ready",
    tier,
    particles: tier === 1 ? PARTICLES.tier1 : PARTICLES.tier2Desktop,
    look: "halftone",
  });
  const withoutRates = (log: readonly EngineEvent[]) =>
    log.filter((event) => event.type !== "frameRate");

  test("REQ-LOAD-01 REQ-TIER-01 REQ-ENG-03 a passing probe sends rendererStarted, then probeStarted with the probe's length, then tierChosen, then ready", async () => {
    const { log, stubs } = await startWith({ environment: facts() });
    const runtime = nth(stubs.built, 0);

    expect(log).toEqual([started("webgpu"), PROBING]);
    expect(PROBING).toEqual({ type: "probeStarted", durationMs: 2000 });

    await playProbe(runtime, 10);
    runtime.frame();

    expect(log).toEqual([
      started("webgpu"),
      PROBING,
      { type: "tierChosen", tier: 1, reason: "probe-pass" },
      ready(1),
    ]);
  });

  for (const [reason, frameMs, frames] of [
    ["probe-slow", 40, 30],
    ["probe-failed", 10, PROBE.minFrames - 1],
  ] as const) {
    test(`REQ-LOAD-01 REQ-TIER-01 a probe that ends ${reason} sends rendererStarted twice, webgpu then webgl2, around one probeStarted`, async () => {
      const { log, stubs } = await startWith({ environment: facts() });

      await playProbe(nth(stubs.built, 0), frameMs, frames);
      nth(stubs.built, 1).frame();

      expect(log).toEqual([
        started("webgpu"),
        PROBING,
        started("webgl2"),
        { type: "tierChosen", tier: 2, reason },
        ready(2),
      ]);
    });
  }

  test("REQ-LOAD-01 REQ-TIER-01 REQ-TIER-02 the decision table's WebGL2 sends rendererStarted and never probeStarted", async () => {
    const desktop = await startTier2();
    desktop.runtime.frame();
    await vi.advanceTimersByTimeAsync(PROBE.durationMs * 2);

    expect(withoutRates(desktop.log)).toEqual([
      started("webgl2"),
      { type: "tierChosen", tier: 2, reason: "no-webgpu" },
      ready(2),
    ]);

    const phone = await startWith({
      environment: facts({ coarsePointer: true }),
    });
    await vi.advanceTimersByTimeAsync(PROBE.durationMs * 2);

    expect(withoutRates(phone.log)).toEqual([
      started("webgl2"),
      { type: "tierChosen", tier: 2, reason: "phone" },
    ]);
  });

  test("REQ-LOAD-01 REQ-TIER-04 a forced tier sends rendererStarted for each runtime it builds and never probeStarted", async () => {
    const one = await startWith({ environment: facts(), forcedTier: 1 });
    nth(one.stubs.built, 0).frame();
    expect(one.log).toEqual([
      started("webgpu"),
      { type: "tierChosen", tier: 1, reason: "forced" },
      ready(1),
    ]);

    const two = await startWith({ environment: facts(), forcedTier: 2 });
    expect(two.log).toEqual([
      started("webgl2"),
      { type: "tierChosen", tier: 2, reason: "forced" },
    ]);

    const three = await startWith({ environment: facts(), forcedTier: 3 });
    expect(three.log).toEqual(still("forced"));

    // setTier on a running engine: the new runtime's own signal, no probe.
    one.engine.setTier(2);
    await settle();
    one.engine.setTier(3);
    await settle();
    expect(withoutRates(one.log).slice(3)).toEqual([
      started("webgl2"),
      { type: "tierChosen", tier: 2, reason: "forced" },
      ...still("forced"),
    ]);
  });

  test("REQ-LOAD-01 REQ-TIER-03 tier 3 from the decision table sends neither signal", async () => {
    const { log, stubs } = await startWith({
      environment: facts({ saveData: true }),
    });
    await vi.advanceTimersByTimeAsync(PROBE.durationMs * 2);

    expect(log).toEqual(still("save-data"));
    expect(stubs.loadRuntime).not.toHaveBeenCalled();
  });

  test("REQ-LOAD-01 REQ-TIER-01 a probe cut short by a hidden tab sends probeStarted again when its window opens again, and never after the probe", async () => {
    const { log, stubs } = await startWith({ environment: facts() });
    const runtime = nth(stubs.built, 0);

    await vi.advanceTimersByTimeAsync(PROBE.durationMs - 1);
    setHidden(true);
    await vi.advanceTimersByTimeAsync(PROBE.durationMs * 3);
    expect(log).toEqual([started("webgpu"), PROBING]);

    setHidden(false);
    expect(log).toEqual([started("webgpu"), PROBING, PROBING]);

    await playProbe(runtime, 10);
    runtime.frame();
    setHidden(true);
    setHidden(false);

    expect(withoutRates(log)).toEqual([
      started("webgpu"),
      PROBING,
      PROBING,
      { type: "tierChosen", tier: 1, reason: "probe-pass" },
      ready(1),
    ]);
  });

  test("REQ-LOAD-01 REQ-TIER-01 a probe that waits for a hidden tab sends probeStarted only when its window opens", async () => {
    documentHidden = true;
    const { log } = await startWith({ environment: facts() });
    await vi.advanceTimersByTimeAsync(PROBE.durationMs * 3);

    expect(log).toEqual([started("webgpu")]);

    setHidden(false);
    expect(log).toEqual([started("webgpu"), PROBING]);
  });

  test("REQ-LOAD-01 REQ-TIER-01 a probe that waits for its host to come into view sends probeStarted only when its window opens", async () => {
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    const stubs = stubRuntimes();
    const { engine, log } = mount({
      environment: facts(),
      loadRuntime: stubs.loadRuntime,
    });
    void engine.start();
    nth(FakeObserver.instances, 0).report(false);
    await settle();
    await vi.advanceTimersByTimeAsync(PROBE.durationMs * 3);

    expect(log).toEqual([started("webgpu")]);

    nth(FakeObserver.instances, 0).report(true);
    expect(log).toEqual([started("webgpu"), PROBING]);
  });

  test("REQ-LOAD-01 REQ-ENG-08 WebGPU that falls back to WebGL2 inside init sends rendererStarted with webgl2 and no probeStarted", async () => {
    const fellBack = await startWith({ environment: facts() }, ["webgl2"]);
    nth(fellBack.stubs.built, 0).frame();
    await vi.advanceTimersByTimeAsync(PROBE.durationMs);

    expect(withoutRates(fellBack.log)).toEqual([
      started("webgl2"),
      { type: "tierChosen", tier: 2, reason: "webgpu-init-fallback" },
      ready(2),
    ]);

    // A WebGPU runtime that cannot be built: only the WebGL2 one after it.
    const rejected = await startWith({ environment: facts() }, ["reject"]);
    expect(rejected.log).toEqual([
      started("webgl2"),
      { type: "tierChosen", tier: 2, reason: "webgpu-init-fallback" },
    ]);
  });

  test("REQ-LOAD-01 REQ-ENG-08 a device lost on tier 1 sends rendererStarted again for the WebGL2 rebuild, and nothing for the still after it", async () => {
    const { log, stubs, runtime } = await startTier1();
    runtime.frame();
    log.length = 0;

    runtime.lose();
    await settle();
    const rebuilt = nth(stubs.built, 1);
    rebuilt.frame();

    expect(withoutRates(log)).toEqual([
      started("webgl2"),
      { type: "tierChosen", tier: 2, reason: "device-lost" },
      ready(2),
    ]);

    rebuilt.lose();
    await settle();

    expect(withoutRates(log).slice(3)).toEqual(still("device-lost"));
  });

  test("REQ-LOAD-01 REQ-ENG-08 a device lost during the probe sends rendererStarted for the WebGL2 rebuild and no second probeStarted", async () => {
    const { log, stubs } = await startWith({ environment: facts() });

    nth(stubs.built, 0).lose();
    await settle();
    await vi.advanceTimersByTimeAsync(PROBE.durationMs);

    expect(withoutRates(log)).toEqual([
      started("webgpu"),
      PROBING,
      started("webgl2"),
      { type: "tierChosen", tier: 2, reason: "device-lost" },
    ]);
  });

  test("REQ-LOAD-01 REQ-ENG-08 a runtime lost before it is handed over, or never built, sends no rendererStarted", async () => {
    const stubs = stubRuntimes();
    const factory: RuntimeFactory = (options) => {
      const isFirst = stubs.requests.length === 0;
      const pending = stubs.factory(options);
      if (isFirst) options.onLost("lost while it was built");
      return pending;
    };
    const lost = mount({
      environment: facts(),
      loadRuntime: () => Promise.resolve(factory),
    });
    void lost.engine.start();
    await settle();

    expect(nth(stubs.built, 0).isDisposed).toBe(true);
    expect(lost.log).toEqual([
      started("webgl2"),
      { type: "tierChosen", tier: 2, reason: "webgpu-init-fallback" },
    ]);

    const none = await startWith({ environment: facts() }, [
      "reject",
      "reject",
    ]);
    expect(none.log).toEqual(still("no-backend"));

    const chunk = mount({
      environment: facts(NO_WEBGPU),
      loadRuntime: () => Promise.reject(new Error("chunk failed")),
    });
    await chunk.engine.start();
    expect(chunk.log).toEqual(still("no-backend"));
  });

  test("REQ-LOAD-01 REQ-TIER-04 REQ-ENG-07 a runtime that resolves after a newer setTier or after dispose sends no rendererStarted", async () => {
    for (const end of ["setTier", "dispose"] as const) {
      const stubs = stubRuntimes();
      const gate = deferred<void>();
      const slowFactory: RuntimeFactory = async (options) => {
        await gate.promise;
        return stubs.factory(options);
      };
      const { engine, log } = mount({
        environment: facts(NO_WEBGPU),
        loadRuntime: () => Promise.resolve(slowFactory),
      });
      void engine.start();
      await settle();

      if (end === "setTier") engine.setTier(3);
      else void engine.dispose();
      await settle();
      gate.resolve();
      await settle();

      expect(nth(stubs.built, 0).isDisposed).toBe(true);
      expect(log).toEqual(end === "setTier" ? still("forced") : []);
    }
  });

  test("REQ-LOAD-01 REQ-ENG-03 a listener that throws on a loading signal stops neither the engine nor the listeners after it", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const stubs = stubRuntimes();
    const { engine } = mount({
      environment: facts(),
      loadRuntime: stubs.loadRuntime,
    });
    engine.on((event) => {
      if (SIGNALS.has(event.type)) throw new Error("a broken loader");
    });
    const heard: EngineEvent[] = [];
    engine.on((event) => {
      heard.push(event);
    });

    void engine.start();
    await settle();
    const runtime = nth(stubs.built, 0);
    await playProbe(runtime, 10);
    runtime.frame();

    expect(heard).toEqual([
      started("webgpu"),
      PROBING,
      { type: "tierChosen", tier: 1, reason: "probe-pass" },
      ready(1),
    ]);
    expect(errors).toHaveBeenCalledTimes(2);
    expect(runtime.running).toBe(true);
    expect(runtime.isDisposed).toBe(false);
  });

  test("REQ-LOAD-01 REQ-ENG-07 a listener that disposes the engine on a loading signal leaves no runtime, timer or canvas behind", async () => {
    for (const signal of ["rendererStarted", "probeStarted"] as const) {
      const stubs = stubRuntimes();
      const { engine, log, canvas } = mount({
        environment: facts(),
        loadRuntime: stubs.loadRuntime,
      });
      let disposal: Promise<void> | null = null;
      engine.on((event) => {
        if (event.type === signal) disposal ??= engine.dispose();
      });

      const starting = engine.start();
      await settle();
      await disposal;
      await starting;

      // Counted before any time passes, so a probe timer set after the
      // dispose would still be waiting here.
      expect(vi.getTimerCount()).toBe(0);
      await vi.advanceTimersByTimeAsync(PROBE.durationMs * 2);
      expect(stubs.built).toHaveLength(1);
      expect(nth(stubs.built, 0).isDisposed).toBe(true);
      expect(nth(stubs.built, 0).running).toBe(false);
      expect(canvas()).toBeNull();
      expect(log).toEqual(
        signal === "rendererStarted"
          ? [started("webgpu")]
          : [started("webgpu"), PROBING],
      );
    }
  });

  test("REQ-LOAD-01 REQ-TIER-04 a tier forced from a probeStarted listener ends the probe, and the forced runtime sends its own rendererStarted", async () => {
    const stubs = stubRuntimes();
    const { engine, log } = mount({
      environment: facts(),
      loadRuntime: stubs.loadRuntime,
    });
    engine.on((event) => {
      if (event.type === "probeStarted") engine.setTier(2);
    });

    void engine.start();
    await settle();
    nth(stubs.built, 1).frame();
    await vi.advanceTimersByTimeAsync(PROBE.durationMs * 2);

    expect(nth(stubs.built, 0).isDisposed).toBe(true);
    expect(stubs.requests.map((request) => request.backend)).toEqual([
      "webgpu",
      "webgl2",
    ]);
    expect(withoutRates(log)).toEqual([
      started("webgpu"),
      PROBING,
      started("webgl2"),
      { type: "tierChosen", tier: 2, reason: "forced" },
      ready(2),
    ]);
  });
});
