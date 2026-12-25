import {
  FRAME_RATE_INTERVAL_MS,
  PARTICLES,
  PROBE,
  SCREEN_CHECK,
} from "./config";
import { decideTier, tier2ParticleCount } from "./tier/decide";
import { readEnvironment } from "./tier/environment";
import { classifyProbe, isScreenLimited } from "./tier/probe";
import type {
  AudioLevels,
  Backend,
  ChapterId,
  Engine,
  EngineEvent,
  EngineListener,
  EngineOptions,
  Environment,
  GpuTier,
  PassCard,
  ProbeVerdict,
  Runtime,
  RuntimeFactory,
  SkyView,
  Stages,
  Tier,
  TierReason,
} from "./types";

// The only way to three.js from here. A dynamic import keeps it out of the
// first load and off tier 3 altogether (REQ-PERF-04, REQ-PERF-07).
const loadDefaultRuntime = (): Promise<RuntimeFactory> =>
  import("./runtime").then((module) => module.createRuntime);

// Written on every canvas the engine makes. The budget check also finds the
// built chunk that holds this file by this string, because that chunk has no
// three.js in it to be found by (REQ-PERF-05, scripts/budget-lib.mjs).
const CANVAS_MARK = "portfolio-field";

/** One runtime and the canvas it draws on. A canvas never serves two. */
interface Field {
  readonly runtime: Runtime;
  readonly canvas: HTMLCanvasElement;
  /** The settled tier has drawn here. The probe's frames do not count. */
  drawn: boolean;
}

interface Probe {
  /** The field's frame times. */
  samples: number[];
  startedAt: number;
  /**
   * The field has read slow, and the screen alone is timed with the field
   * paused (SCREEN_CHECK).
   */
  checksScreen: boolean;
  /** Null while the probe waits for the field to be in view. */
  timer: ReturnType<typeof setTimeout> | null;
  /** The next empty frame of the screen's check; null outside it. */
  emptyFrame: number | null;
  /** A null verdict means the probe was abandoned. */
  end(verdict: ProbeVerdict | null): void;
}

/**
 * The engine without three.js: it chooses the tier, owns the canvas inside
 * the host, loads the runtime only when a GPU tier is possible and pauses the
 * field whenever nobody can see it.
 */
export function createEngine(
  host: HTMLElement,
  options: EngineOptions = {},
): Engine {
  const doc = host.ownerDocument;
  const loadRuntime = options.loadRuntime ?? loadDefaultRuntime;
  const readFacts = options.environment ?? readEnvironment;
  const listeners = new Set<EngineListener>();
  const flows = new Set<Promise<void>>();

  // Every start, tier change, lost device and dispose takes a new number.
  // Async work that wakes up under an older number stops and cleans up.
  let generation = 0;
  let started = false;
  let disposed = false;
  let disposal: Promise<void> | null = null;

  // Undefined: the decision table and the probe choose (setTier(null)).
  let forcedTier: Tier | undefined = options.forcedTier;
  let calm = options.calm === true;
  let story: readonly [ChapterId, number] | null = null;
  let pointer: readonly [number, number, boolean] | null = null;
  let stages: Stages | null = null;
  let passes: readonly PassCard[] | null = null;
  let sky: SkyView | null = null;
  let audio: AudioLevels | null = null;
  let facts: Promise<Environment> | null = null;

  let canvas: HTMLCanvasElement | null = null;
  let field: Field | null = null;
  // Null until a GPU tier is settled, so also during the probe.
  let chosen: GpuTier | null = null;
  let probe: Probe | null = null;
  let running = false;

  let intersecting = true;
  let observer: IntersectionObserver | null = null;

  let readySent = false;
  let readyWaiters: Array<() => void> = [];

  let rateTimer: ReturnType<typeof setInterval> | null = null;
  let rateFrames = 0;
  let rateSince = 0;

  const stale = (gen: number): boolean => gen !== generation;

  function emit(event: EngineEvent): void {
    if (disposed) return;
    for (const listener of [...listeners]) {
      if (!listeners.has(listener)) continue;
      try {
        listener(event);
      } catch (error) {
        // A listener that throws must not stop the engine or the listeners
        // after it.
        console.error(error);
      }
    }
  }

  function releaseWaiters(): void {
    const waiters = readyWaiters;
    readyWaiters = [];
    for (const resolve of waiters) resolve();
  }

  function sendReady(tier: Tier): void {
    readySent = true;
    // The page's tier readout states this count, so it is the live runtime's
    // own, never a configured one: the page claims only what the device draws.
    const particles = tier === 3 ? 0 : (field?.runtime.particleCount ?? 0);
    // The look the runtime really draws, which can be soft where the
    // halftone was asked for: the page draws a live pass only on the
    // halftone.
    const look = tier === 3 ? undefined : field?.runtime.look;
    emit(
      look === undefined
        ? { type: "ready", tier, particles }
        : { type: "ready", tier, particles, look },
    );
    releaseWaiters();
  }

  function replaceCanvas(): HTMLCanvasElement {
    canvas?.remove();
    const next = doc.createElement("canvas");
    next.dataset.engine = CANVAS_MARK;
    next.style.display = "block";
    next.style.width = "100%";
    next.style.height = "100%";
    host.append(next);
    canvas = next;
    return next;
  }

  function removeCanvas(): void {
    canvas?.remove();
    canvas = null;
  }

  function reportRate(): void {
    const now = performance.now();
    const elapsedMs = now - rateSince;
    if (elapsedMs > 0) {
      emit({ type: "frameRate", fps: (rateFrames * 1000) / elapsedMs });
    }
    rateFrames = 0;
    rateSince = now;
  }

  function stopRate(): void {
    if (rateTimer === null) return;
    clearInterval(rateTimer);
    rateTimer = null;
  }

  function openProbeWindow(state: Probe): void {
    state.samples = [];
    state.startedAt = performance.now();
    state.timer = setTimeout(() => {
      state.timer = null;
      const verdict = classifyProbe(state.samples);
      if (verdict !== "slow") {
        state.end(verdict);
        return;
      }
      state.checksScreen = true;
      sync();
    }, PROBE.durationMs);
    // Sent once the timer is set, so a listener that disposes the engine or
    // forces a tier here ends this window and clears its timer.
    emit({ type: "probeStarted", durationMs: PROBE.durationMs });
  }

  /**
   * Times the browser's own frames while the field is paused, its canvas
   * still hidden, and ends the probe on what they say (REQ-TIER-01). No event
   * goes out: the loader's test step stays at its end until the tier comes.
   */
  function openScreenCheck(state: Probe): void {
    const emptyTimes: number[] = [];
    const startedAt = performance.now();
    let previous: number | null = null;

    const tick = (time: number) => {
      state.emptyFrame = requestAnimationFrame(tick);
      const isWarm = performance.now() - startedAt >= SCREEN_CHECK.warmupMs;
      if (isWarm && previous !== null) emptyTimes.push(time - previous);
      previous = time;
    };
    state.emptyFrame = requestAnimationFrame(tick);
    state.timer = setTimeout(() => {
      state.end(isScreenLimited(state.samples, emptyTimes) ? "pass" : "slow");
    }, SCREEN_CHECK.durationMs);
  }

  /** Stops the probe's window, or its check of the screen, half way. */
  function closeProbeWindow(state: Probe): void {
    if (state.timer !== null) clearTimeout(state.timer);
    state.timer = null;
    if (state.emptyFrame !== null) cancelAnimationFrame(state.emptyFrame);
    state.emptyFrame = null;
  }

  /** Runs one runtime call. False when the field is no longer the live one. */
  function attempt(target: Field, action: (runtime: Runtime) => void): boolean {
    try {
      action(target.runtime);
    } catch {
      lose(target);
    }
    return field === target;
  }

  /**
   * The one place that starts and stops the field (REQ-ENG-07). It runs while
   * the document is visible and the host is in view, and then only for the
   * probe's window or for a settled tier with calm off.
   */
  function sync(): void {
    const target = field;
    if (target === null) return;

    const inView = !doc.hidden && intersecting;
    const wanted =
      inView &&
      (probe !== null ? !probe.checksScreen : chosen !== null && !calm);

    if (wanted !== running) {
      running = wanted;
      const alive = attempt(target, (runtime) => {
        if (wanted) runtime.run();
        else runtime.pause();
      });
      if (!alive) return;
    }

    if (probe !== null) {
      if (inView && probe.timer === null) {
        if (probe.checksScreen) openScreenCheck(probe);
        else openProbeWindow(probe);
      } else if (!inView && probe.timer !== null) {
        // Frames from before a hidden tab say nothing about the GPU or the
        // screen, so whichever was being timed starts again from nothing
        // when the field is back in view.
        closeProbeWindow(probe);
      }
    }

    const reporting = running && probe === null;
    if (reporting && rateTimer === null) {
      rateFrames = 0;
      rateSince = performance.now();
      rateTimer = setInterval(reportRate, FRAME_RATE_INTERVAL_MS);
    } else if (!reporting) {
      stopRate();
    }
  }

  /** The field the page's story and pointer reach: none until a tier is settled. */
  function listening(): Field | null {
    return chosen === null ? null : field;
  }

  // The canvas the probe ran on stays hidden until the tier it settled on has
  // drawn there, so the first frame anyone sees is that tier's own, already
  // on the page's chapter.
  function showDrawn(target: Field): void {
    if (target.drawn) return;
    target.drawn = true;
    target.canvas.style.removeProperty("visibility");
  }

  function onFrame(target: Field, frameMs: number): void {
    if (field !== target) return;

    if (probe !== null) {
      const counted =
        probe.timer !== null &&
        !probe.checksScreen &&
        performance.now() - probe.startedAt >= PROBE.warmupMs;
      if (counted) probe.samples.push(frameMs);
      return;
    }

    if (chosen === null) return;
    showDrawn(target);
    if (rateTimer !== null) rateFrames += 1;
    if (!readySent) sendReady(chosen);
  }

  async function discard(runtime: Runtime): Promise<void> {
    try {
      runtime.pause();
      await runtime.dispose();
    } catch {
      // A runtime that cannot dispose is already gone; nothing is left to free.
    }
  }

  /** Lets go of the live runtime. Its canvas stays until the next one is built. */
  async function retire(): Promise<void> {
    probe?.end(null);
    stopRate();
    const target = field;
    field = null;
    chosen = null;
    running = false;
    if (target !== null) await discard(target.runtime);
  }

  function settleStill(reason: TierReason): void {
    const gen = generation;
    removeCanvas();
    emit({ type: "tierChosen", tier: 3, reason });
    // A listener may have forced another tier; that flow sends its own ready.
    if (stale(gen)) return;
    sendReady(3);
  }

  /** Calm mode: one settled frame stays on screen (REQ-A11Y-03, REQ-A11Y-04). */
  function drawStill(target: Field): void {
    let pending: Promise<void>;
    try {
      pending = target.runtime.drawStill();
    } catch {
      lose(target);
      return;
    }
    pending.then(
      () => {
        if (field !== target) return;
        showDrawn(target);
        if (chosen !== null && !readySent) sendReady(chosen);
      },
      () => lose(target),
    );
  }

  function adopt(target: Field, tier: GpuTier, reason: TierReason): void {
    chosen = tier;
    // The story and pointer reach a field only from here, so the tier 1
    // probe times the whole ambient field at the real count, whatever
    // chapter the page is on (REQ-TIER-01). A first story is seated at the
    // runtime's next step, before its canvas is shown. The stage goes first,
    // so that seat already puts the dot and the shapes where the page wants
    // them. The pass cards, the sky and the sound come last: they change
    // only what is drawn, where the contact chapter's stars sit and how the
    // about strands move. An easter egg, a ripple and a carry are never sent
    // again: each played on the field it was sent to.
    const heard = attempt(target, (live) => {
      if (stages !== null) live.setStage(stages);
      if (story !== null) live.setStory(...story);
      if (pointer !== null) live.setPointer(...pointer);
      if (passes !== null) live.setPasses(passes);
      if (sky !== null) live.setSky(sky);
      if (audio !== null) live.setAudio(audio);
    });
    if (!heard) return;

    emit({ type: "tierChosen", tier, reason });
    // A listener may have disposed the engine or forced another tier.
    if (field !== target) return;

    sync();
    if (field !== target) return;

    if (calm) drawStill(target);
  }

  async function build(backend: Backend, gen: number): Promise<Field | null> {
    // One canvas holds one context type for life, so each runtime gets its own.
    const surface = replaceCanvas();
    let target: Field | null = null;
    let lostEarly = false;
    let runtime: Runtime;

    try {
      const environment = await (facts ??= readFacts());
      const create = await loadRuntime();
      if (stale(gen)) return null;

      runtime = await create({
        canvas: surface,
        backend,
        particleCount: {
          webgpu: options.particleCount ?? PARTICLES.tier1,
          webgl2:
            options.particleCount ??
            tier2ParticleCount(environment.coarsePointer),
        },
        look: options.look ?? "halftone",
        onFrame: (frameMs) => {
          if (target !== null) onFrame(target, frameMs);
        },
        onLost: () => {
          if (target !== null) lose(target);
          else lostEarly = true;
        },
      });
    } catch (error) {
      // Outside production the console says why: a tier reason such as
      // "webgpu-init-fallback" or "no-backend" names only the outcome, and
      // from the page a browser with its graphics turned off looks the same
      // as a broken build. Each call site tests NODE_ENV itself, so the
      // production build drops the message whole; renderer failures reach
      // analytics (REQ-ENG-10).
      if (process.env.NODE_ENV !== "production") {
        console.warn(`engine: the ${backend} renderer could not start`, error);
      }
      return null;
    }

    // Superseded while it was being built, or lost before it could be used.
    if (stale(gen) || lostEarly) {
      await discard(runtime);
      return null;
    }

    target = { runtime, canvas: surface, drawn: false };
    field = target;
    // The backend that came up, which can be WebGL2 where WebGPU was asked
    // for. A listener may force a tier or dispose the engine here; the
    // callers find their generation stale and stop.
    emit({ type: "rendererStarted", backend: runtime.backend });
    return target;
  }

  async function enterWebgl2(reason: TierReason, gen: number): Promise<void> {
    const target = await build("webgl2", gen);
    if (stale(gen)) return;
    if (target === null) {
      settleStill("no-backend");
      return;
    }
    adopt(target, 2, reason);
  }

  /**
   * Runs the ambient field unseen, with no story, and judges its frame times
   * (REQ-TIER-01). A slow reading passes all the same when the screen turns
   * out to be what is slow.
   */
  function measure(target: Field): Promise<ProbeVerdict | null> {
    return new Promise((resolve) => {
      const state: Probe = {
        samples: [],
        startedAt: 0,
        checksScreen: false,
        timer: null,
        emptyFrame: null,
        end(verdict) {
          closeProbeWindow(state);
          if (probe === state) probe = null;
          resolve(verdict);
        },
      };
      probe = state;
      target.canvas.style.visibility = "hidden";
      sync();
    });
  }

  async function choose(gen: number): Promise<void> {
    await retire();
    if (stale(gen)) return;

    const environment = await (facts ??= readFacts());
    if (stale(gen)) return;

    const decision = decideTier(
      environment,
      forcedTier,
      options.particleCount ?? PARTICLES.tier1,
    );
    if (decision.kind === "still") {
      settleStill(decision.reason);
      return;
    }
    if (decision.kind === "webgl2") {
      await enterWebgl2(decision.reason, gen);
      return;
    }

    const target = await build("webgpu", gen);
    if (stale(gen)) return;
    if (target === null) {
      // Not proof that nothing can draw: a device lost as it starts, or a
      // runtime that throws while it is set up, fails here with WebGL2 never
      // tried. WebGL2 gets its own canvas and its own attempt.
      await enterWebgl2("webgpu-init-fallback", gen);
      return;
    }
    // The renderer falls back to WebGL2 by itself when WebGPU fails to start
    // (three r187), and that canvas is still good for WebGL2.
    if (target.runtime.backend === "webgl2") {
      adopt(target, 2, "webgpu-init-fallback");
      return;
    }
    if (decision.kind === "webgpu") {
      adopt(target, 1, decision.reason);
      return;
    }

    const verdict = await measure(target);
    if (verdict === null || stale(gen)) return;
    if (verdict === "pass") {
      adopt(target, 1, "probe-pass");
      return;
    }

    await retire();
    if (stale(gen)) return;
    await enterWebgl2(verdict === "slow" ? "probe-slow" : "probe-failed", gen);
  }

  /** A lost device drops one tier and never comes back up (REQ-ENG-08). */
  async function recover(lost: Backend, gen: number): Promise<void> {
    await retire();
    if (stale(gen)) return;
    if (lost === "webgl2") {
      settleStill("device-lost");
      return;
    }
    await enterWebgl2("device-lost", gen);
  }

  function launch(work: (gen: number) => Promise<void>): void {
    generation += 1;
    readySent = false;
    const gen = generation;

    const flow: Promise<void> = work(gen)
      .catch(async (error: unknown) => {
        // start() never rejects: anything unforeseen ends on the still frame.
        if (process.env.NODE_ENV !== "production") {
          console.error("engine: the field stopped on an error", error);
        }
        if (stale(gen)) return;
        await retire();
        if (!stale(gen)) settleStill("no-backend");
      })
      .finally(() => {
        flows.delete(flow);
      });
    flows.add(flow);
  }

  function lose(target: Field): void {
    if (disposed || field !== target) return;
    const lost = target.runtime.backend;
    launch((gen) => recover(lost, gen));
  }

  function attach(): void {
    doc.addEventListener("visibilitychange", sync);
    // Without the observer the host counts as in view.
    if (typeof IntersectionObserver !== "function") return;
    observer = new IntersectionObserver((entries) => {
      const latest = entries[entries.length - 1];
      if (latest === undefined) return;
      intersecting = latest.isIntersecting;
      sync();
    });
    observer.observe(host);
  }

  async function teardown(): Promise<void> {
    disposed = true;
    generation += 1;
    doc.removeEventListener("visibilitychange", sync);
    observer?.disconnect();
    observer = null;
    listeners.clear();
    releaseWaiters();

    const retired = retire();
    removeCanvas();
    await retired;
    // A runtime still being built when dispose was called is disposed by its
    // own flow; wait for that too, so nothing of this engine outlives it.
    await Promise.all([...flows]);
  }

  return {
    start() {
      if (disposed) return Promise.resolve();
      if (!started) {
        started = true;
        attach();
        launch(choose);
      }
      if (readySent) return Promise.resolve();
      return new Promise((resolve) => {
        readyWaiters.push(resolve);
      });
    },

    setTier(tier) {
      if (disposed) return;
      // null hands the choice back: the decision table, then the probe where
      // it sends one, as on a first start, with the decision's own reason.
      forcedTier = tier ?? undefined;
      if (started) launch(choose);
    },

    setStory(chapter, progress) {
      if (disposed) return;
      story = [chapter, progress];
      const target = listening();
      if (target !== null) {
        attempt(target, (runtime) => runtime.setStory(chapter, progress));
      }
    },

    setStage(next) {
      if (disposed) return;
      stages = next;
      const target = listening();
      if (target !== null) {
        attempt(target, (runtime) => runtime.setStage(next));
      }
    },

    setPasses(cards) {
      if (disposed) return;
      passes = cards;
      const target = listening();
      if (target !== null) {
        attempt(target, (runtime) => runtime.setPasses(cards));
      }
    },

    setSky(view) {
      if (disposed) return;
      sky = view;
      const target = listening();
      if (target !== null) {
        attempt(target, (runtime) => runtime.setSky(view));
      }
    },

    playEgg(egg) {
      // Only a running field with calm off plays one; anything else, the
      // probe and tier 3 among them, ignores it, and nothing is kept.
      if (disposed || calm || !running) return;
      const target = listening();
      if (target !== null) attempt(target, (runtime) => runtime.playEgg(egg));
    },

    ripple() {
      // As an easter egg: only a running field with calm off plays one, and
      // nothing is kept, so a ripple is never played late on a new runtime.
      if (disposed || calm || !running) return;
      const target = listening();
      if (target !== null) attempt(target, (runtime) => runtime.ripple());
    },

    carry(move) {
      // As a ripple, nothing is kept: a carry that comes before a tier is
      // settled (the probe, a field still being built) or on tier 3 is
      // dropped, never played late on a runtime the page has moved past.
      // Unlike a ripple it reaches a paused field too: the page sends the
      // gather as it shows the field again, before the field is back in
      // view, and the runtime plays it once it runs.
      if (disposed || calm) return;
      const target = listening();
      if (target !== null) attempt(target, (runtime) => runtime.carry(move));
    },

    setAudio(levels) {
      if (disposed) return;
      audio = levels === null ? null : [levels[0], levels[1], levels[2]];
      const target = listening();
      if (target !== null) {
        attempt(target, (runtime) => runtime.setAudio(audio));
      }
    },

    setPointer(x, y, active) {
      if (disposed) return;
      pointer = [x, y, active];
      const target = listening();
      if (target !== null) {
        attempt(target, (runtime) => runtime.setPointer(x, y, active));
      }
    },

    setCalm(on) {
      if (disposed || calm === on) return;
      calm = on;
      const target = field;
      if (target === null || chosen === null) return;
      sync();
      if (calm && field === target) drawStill(target);
    },

    on(listener) {
      if (disposed) return () => undefined;
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    dispose() {
      disposal ??= teardown();
      return disposal;
    },
  };
}
