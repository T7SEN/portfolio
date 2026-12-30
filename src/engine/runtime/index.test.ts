import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { EGG_SECONDS, PASSES, WORK_SHAPES } from "../story";
import type {
  Backend,
  ChapterId,
  FieldLook,
  PassCard,
  PassId,
  RuntimeOptions,
} from "../types";
import {
  AUDIO_LIFT,
  EGG_CHUNK,
  GG_CRUMBLE,
  eggFrame,
  eggLight,
  eggPlacement,
  heldShare,
  litShare,
} from "./eggs";
import {
  CARRY_KIND,
  DOT_BACK,
  DOT_GONE,
  FRAME_GONE,
  PICTURE_STEP_PX,
  REFORM_LAND,
  TITLE_STEP_PX,
  areaShare,
  carryLength,
  carryLights,
} from "./carry";
import { viewFor } from "./field";
import { sprinkle } from "./halftone-rules";
import { RIPPLE_SECONDS } from "./ripple";
import {
  DOT_SWELL,
  MARK_LET_GO_AWAY_SECONDS,
  MARK_LET_GO_SECONDS,
  dotSwell,
  dotTravel,
  openLineClear,
  orbitAxes,
  FLOW_SHARE,
  STRANDS_SPEED,
} from "./story";

// The runtime with three.js, the simulation and the field replaced by
// recorders: jsdom has no GPU, and what is checked here is the order of the
// runtime's own calls, not what the renderer draws.
const fakes = vi.hoisted(() => {
  interface LostInfo {
    api: string;
    message: string;
    reason: string | null;
    originalEvent: unknown;
  }

  const state = {
    log: [] as string[],
    /** The reseat value each compute call ran with. */
    computes: [] as number[],
    /** The pointer's push each compute call ran with. */
    pushes: [] as number[],
    pointerStrength: { value: 0 },
    /** Where the field was last told the pointer is. */
    pointerAt: [0, 0] as [number, number],
    reseat: { value: 0 },
    stepSeconds: { value: 0 },
    /** The field chapter's ellipse, as the runtime sets it. */
    orbit: { value: vector() },
    /** How far the open lines keep from the middle, as the runtime sets it. */
    lineClear: { value: 0 },
    /** The story's uniforms, as the fake simulation hands them out. */
    story: {
      release: { value: 1 },
      shapeFrom: { value: 0 },
      shapeTo: { value: 0 },
      shapeMix: { value: 0 },
      shapeScaleFrom: { value: 1 },
      shapeScaleTo: { value: 1 },
      shapeWeight: { value: 0 },
      shapeLoose: { value: 0 },
      sheetWeight: { value: 0 },
      strandsWeight: { value: 0 },
      skyWeight: { value: 0 },
      skyPixel: { value: 0 },
      keep: { value: 0 },
      noiseLevel: { value: 1 },
      pulse: { value: 0 },
      dotCentre: { value: vector() },
      dotSwell: { value: 1 },
      dotSeed: { value: vector() },
      rankScale: { value: Math.SQRT1_2 },
      shapeCentre: { value: vector() },
      // Seconds since the ripple began, as the runtime last set them.
      rippleSeconds: { value: 0 },
    },
    /** Each advanceFlow call: the step's seconds and the release it ran with. */
    flows: [] as Array<[number, number]>,
    resetFlows: 0,
    /** Every egg moment the simulation was handed, with its band and scale. */
    eggs: [] as Array<{
      frame: Record<string, number>;
      shape: number;
      scale: number;
      chunk: number;
    }>,
    /** Every strand lift and phase the simulation was handed. */
    strands: [] as Array<{ lifts: number[]; phases: number[] }>,
    /** Every targets object applyTargets was handed. */
    applied: [] as unknown[],
    /** Every depth the field's focus plane was moved to. */
    focus: [] as number[],
    light: { value: 1 },
    /** The field's draw offset, swirl, sprinkle and grids, as last set. */
    drawOffset: [0, 0] as [number, number],
    swirl: 0,
    sprinkle: [0, 0] as [number, number],
    grids: [] as Array<Record<string, number>>,
    /** Whether each field was asked for the velocity pass's draw. */
    velocityAsked: [] as boolean[],
    /** Each pass viewer made: whether it was given a velocity draw. */
    passesBuilt: [] as boolean[],
    /** How many times the pass viewer was asked to build its pipelines. */
    passWarms: 0,
    /** The laid out cards of every pass render, in order. */
    passRenders: [] as Array<
      Array<{
        pass: string;
        crop: { x: number; y: number; width: number; height: number };
        sharpness: number;
      }>
    >,
    /** What the start check reports, and the halftone each runtime made. */
    halftoneWorks: true,
    halftones: [] as Array<{
      resizes: Array<[number, number, number]>;
      hero: Record<string, number> | null;
      frame: Record<string, number> | null;
      formed: number;
    }>,
    /** Every atlas texture made, and the texture each simulation was given. */
    textures: [] as Array<Record<string, unknown>>,
    /** Every sky update: the view, the frame and the world place of 0, 0. */
    skyUpdates: [] as Array<{
      view: unknown;
      frame: { width: number; height: number; horizon: number };
      origin: { x: number; y: number };
    }>,
    simulationAtlas: [] as unknown[],
    packs: 0,
    /** The carry's first and seat values each compute call ran with. */
    carrySteps: [] as Array<{ kind: number; first: number; seat: number }>,
    /** Every re-form's packed targets and lights, as the simulation got them. */
    carryTargets: [] as Array<{
      titleCount: number;
      pictureCount: number;
      lights: { title: number; picture: number };
    }>,
    /** The points the fake title sampler hands out, x, y pairs in CSS px. */
    titlePoints: [] as number[],
    /** What the fake Timer hands out as the time since the last frame. */
    delta: 1 / 60,
    /** The options each renderer was built with. */
    rendererOptions: [] as Array<Record<string, unknown>>,
    isWebGL: false,
    lostDuringInit: false,
    renderThrows: false,
    computeThrows: false,
    throwingPart: "",
    loop: null as ((time: number) => void) | null,
    /** How often the runtime asked its timer to leave the time passed out. */
    timerResets: 0,
    lose: (message: string): void => {
      void message;
    },
    resize: (): void => undefined,
  };

  function vector() {
    return {
      x: 0,
      y: 0,
      set(x: number, y: number) {
        this.x = x;
        this.y = y;
      },
    };
  }

  const part = (name: string) => ({
    dispose() {
      if (state.throwingPart === name) throw new Error(`${name} is stuck`);
      state.log.push(`${name} dispose`);
    },
  });

  /** The carry's uniforms, as the fake simulation hands them out. */
  const carry = {
    kind: { value: 0 },
    clock: { value: 0 },
    length: { value: 1 },
    first: { value: 0 },
    seat: { value: 0 },
    centre: { value: vector() },
    far: { value: 1 },
    pixel: { value: 0 },
    light: { value: 1 },
    fade: { value: 1 },
    targets: part("carry targets"),
    // As carry-nodes.ts does.
    apply(
      moment: { kind: number; light: number; fade: number },
      clock: number,
      length: number,
    ) {
      carry.kind.value = moment.kind;
      carry.clock.value = clock;
      carry.length.value = length;
      carry.light.value = moment.light;
      carry.fade.value = moment.fade;
    },
    rest() {
      carry.kind.value = 0;
      carry.clock.value = 0;
      carry.first.value = 0;
      carry.seat.value = 0;
      carry.light.value = 1;
      carry.fade.value = 1;
    },
    setTargets(
      packed: { titleCount: number; pictureCount: number },
      lights: { title: number; picture: number },
    ) {
      state.carryTargets.push({
        titleCount: packed.titleCount,
        pictureCount: packed.pictureCount,
        lights: { ...lights },
      });
    },
  };

  class DataTexture {
    minFilter = "";
    magFilter = "";
    generateMipmaps = true;
    needsUpdate = false;

    constructor(
      data: Float32Array,
      width: number,
      height: number,
      format: string,
      type: string,
    ) {
      state.textures.push({ data, width, height, format, type, texture: this });
    }

    dispose() {
      if (state.throwingPart === "atlas") throw new Error("atlas is stuck");
      state.log.push("atlas dispose");
    }
  }

  class Timer {
    connect() {
      state.log.push("timer connect");
    }
    update() {}
    reset() {
      state.timerResets += 1;
    }
    getDelta() {
      return state.delta;
    }
    dispose() {
      state.log.push("timer dispose");
    }
  }

  class WebGPURenderer {
    readonly backend: object;

    constructor(options: Record<string, unknown>) {
      state.rendererOptions.push(options);
      this.backend = state.isWebGL ? { isWebGLBackend: true } : {};
      state.lose = (message) =>
        this.onDeviceLost({
          api: "WebGPU",
          message,
          reason: null,
          originalEvent: null,
        });
    }

    onDeviceLost(info: LostInfo) {
      state.log.push(`three marks lost: ${info.message}`);
    }

    init() {
      if (state.lostDuringInit) state.lose("lost while starting");
      return Promise.resolve(this);
    }

    setClearColor() {}

    setDrawingBufferSize(width: number, height: number, ratio: number) {
      state.log.push(`size ${width} ${height} ${ratio}`);
    }

    compute() {
      if (state.computeThrows) throw new Error("compute broke");
      state.computes.push(state.reseat.value);
      state.pushes.push(state.pointerStrength.value);
      state.carrySteps.push({
        kind: carry.kind.value,
        first: carry.first.value,
        seat: carry.seat.value,
      });
    }

    render() {
      if (state.renderThrows) throw new Error("render broke");
      state.log.push("render");
    }

    setAnimationLoop(callback: ((time: number) => void) | null) {
      state.loop = callback;
      state.log.push(callback === null ? "loop off" : "loop on");
    }

    dispose() {
      state.log.push("renderer dispose");
      return Promise.resolve();
    }
  }

  class ResizeObserver {
    constructor(callback: () => void) {
      state.resize = callback;
    }
    observe() {
      state.log.push("observer observe");
    }
    disconnect() {
      state.log.push("observer disconnect");
    }
  }

  /** The push of an active pointer, standing in for field.ts's force. */
  const PUSH = 0.15;

  /** A halftone that records what the runtime sets and draws through it. */
  function createHalftone(count: number) {
    state.log.push(`halftone for ${count}`);
    const record = {
      resizes: [] as Array<[number, number, number]>,
      hero: null as Record<string, number> | null,
      frame: null as Record<string, number> | null,
      formed: 0,
    };
    state.halftones.push(record);
    return {
      resize(
        grid: { columns: number; rows: number },
        width: number,
        height: number,
        ratio: number,
      ) {
        void width;
        void height;
        record.resizes.push([grid.columns, grid.rows, ratio]);
      },
      setHero(hero: Record<string, number>) {
        record.hero = { ...hero };
      },
      setFrame(frame: Record<string, number>) {
        record.frame = { ...frame };
      },
      setFormed(value: number) {
        record.formed = value;
      },
      // The splat goes through the renderer, so a draw still logs "render".
      render(renderer: { render: () => void }) {
        state.log.push("halftone render");
        renderer.render();
      },
      dispose() {
        if (state.throwingPart === "halftone") {
          throw new Error("halftone is stuck");
        }
        state.log.push("halftone dispose");
      },
    };
  }

  function halftoneWorks() {
    state.log.push("halftone check");
    return Promise.resolve(state.halftoneWorks);
  }

  /** A pass viewer that records the cards the runtime lays out for it. */
  function createPasses(halftone: unknown, velocity: unknown) {
    void halftone;
    state.passesBuilt.push(velocity !== null);
    return {
      render(
        renderer: unknown,
        cards: Array<{
          pass: string;
          crop: { x: number; y: number; width: number; height: number };
          sharpness: number;
        }>,
      ) {
        void renderer;
        state.log.push("passes render");
        state.passRenders.push(
          cards.map(({ pass, crop, sharpness }) => ({ pass, crop, sharpness })),
        );
      },
      warm() {
        state.passWarms += 1;
      },
      dispose() {
        if (state.throwingPart === "passes") throw new Error("passes stuck");
        state.log.push("passes dispose");
      },
    };
  }

  return {
    state,
    part,
    carry,
    PUSH,
    DataTexture,
    Timer,
    WebGPURenderer,
    ResizeObserver,
    createHalftone,
    halftoneWorks,
    createPasses,
  };
});

vi.mock("three/webgpu", () => ({
  DataTexture: fakes.DataTexture,
  FloatType: "float type",
  NearestFilter: "nearest",
  RGBAFormat: "rgba",
  Timer: fakes.Timer,
  WebGPURenderer: fakes.WebGPURenderer,
}));

vi.mock("./halftone", () => ({
  createHalftone: fakes.createHalftone,
  halftoneWorks: fakes.halftoneWorks,
}));

vi.mock("./passes", () => ({
  createPasses: fakes.createPasses,
}));

// jsdom draws no text; the title's points are handed out as set.
vi.mock("./carry-title", () => ({
  sampleTitle: () => [...fakes.state.titlePoints],
}));

// Every shape gets the same square box, so its fit is easy to predict.
vi.mock("./atlas", async () => {
  const { WORK_SHAPES: shapes } = await import("../story");
  const ids = ["logo", "wordmark", ...shapes, "gg"];
  return {
    packAtlas: () => {
      fakes.state.packs += 1;
      return {
        data: new Float32Array(16),
        width: 2,
        height: 2,
        extents: Object.fromEntries(
          ids.map((id) => [id, { halfWidth: 1, halfHeight: 1, area: 2 }]),
        ),
        index: Object.fromEntries(ids.map((id, index) => [id, index])),
      };
    },
  };
});

vi.mock("./sky-field", () => ({
  createSkyField: () => ({
    stars: "sky stars",
    segments: "sky segments",
    picks: "sky picks",
    segmentCount: 657,
    update(
      view: unknown,
      frame: { width: number; height: number; horizon: number },
      toWorld: (x: number, y: number) => { x: number; y: number },
    ) {
      fakes.state.skyUpdates.push({ view, frame, origin: toWorld(0, 0) });
    },
    dispose() {
      if (fakes.state.throwingPart === "sky") throw new Error("sky is stuck");
      fakes.state.log.push("sky dispose");
    },
  }),
}));

vi.mock("./simulation", () => ({
  FORM_PULL: 9,
  FORM_DRAG: 5.5,
  createSimulation: (count: number, view: unknown, atlas: unknown) => {
    void view;
    fakes.state.simulationAtlas.push(atlas);
    const { story: uniforms } = fakes.state;
    return {
      count,
      positions: { value: fakes.part("positions") },
      velocities: { value: fakes.part("velocities") },
      seeds: { value: fakes.part("seeds") },
      stepSeconds: fakes.state.stepSeconds,
      elapsedSeconds: { value: 0 },
      reseat: fakes.state.reseat,
      orbit: fakes.state.orbit,
      lineClear: fakes.state.lineClear,
      ...uniforms,
      update: fakes.part("update"),
      carry: fakes.carry,
      // As simulation.ts does: every target uniform from the targets.
      applyTargets(
        targets: {
          shapeFrom: string;
          shapeTo: string;
          shapeMix: number;
          shape: number;
          sheet: number;
          strands: number;
          sky: number;
          keep: number;
          noise: number;
        },
        index: Record<string, number>,
      ) {
        fakes.state.applied.push(targets);
        uniforms.shapeFrom.value = index[targets.shapeFrom] ?? -1;
        uniforms.shapeTo.value = index[targets.shapeTo] ?? -1;
        uniforms.shapeMix.value = targets.shapeMix;
        uniforms.shapeWeight.value = targets.shape;
        uniforms.sheetWeight.value = targets.sheet;
        uniforms.strandsWeight.value = targets.strands;
        uniforms.skyWeight.value = targets.sky;
        uniforms.keep.value = targets.keep;
        uniforms.noiseLevel.value = targets.noise;
      },
      advanceFlow(seconds: number, release: number) {
        fakes.state.flows.push([seconds, release]);
      },
      resetFlow() {
        fakes.state.resetFlows += 1;
      },
      applyEgg(
        frame: Record<string, number>,
        shape: number,
        scale: number,
        halfHeight = 0,
        chunk = 0,
      ) {
        void halfHeight;
        fakes.state.eggs.push({ frame: { ...frame }, shape, scale, chunk });
      },
      setStrands(lifts: number[], phases: number[]) {
        fakes.state.strands.push({ lifts: [...lifts], phases: [...phases] });
      },
    };
  },
}));

vi.mock("./field", () => ({
  viewFor: (aspect: number) => ({
    halfWidth: aspect,
    halfHeight: 1,
    cameraDistance: 5,
  }),
  createField: (simulation: unknown, look: string, velocityPass = false) => {
    void simulation;
    fakes.state.log.push(`field ${look}`);
    fakes.state.velocityAsked.push(velocityPass);
    return {
      scene: {},
      camera: {},
      material: fakes.part("material"),
      // As field.ts does: the velocity draw only for the halftone.
      velocity:
        velocityPass && look === "halftone"
          ? { scene: {}, ...fakes.part("velocity draw") }
          : null,
      light: fakes.state.light,
      setAspect(aspect: number) {
        fakes.state.log.push(`aspect ${aspect}`);
        return { halfWidth: aspect, halfHeight: 1, cameraDistance: 5 };
      },
      setGrid(grid: Record<string, number>) {
        fakes.state.grids.push({ ...grid });
      },
      setFocus(depth: number) {
        fakes.state.focus.push(depth);
      },
      // As field.ts does: an inactive pointer has no push.
      setPointer(x: number, y: number, active: boolean) {
        fakes.state.pointerAt = [x, y];
        fakes.state.pointerStrength.value = active ? fakes.PUSH : 0;
      },
      setDrawOffset(x: number, y: number) {
        fakes.state.drawOffset = [x, y];
      },
      setSwirl(amount: number) {
        fakes.state.swirl = amount;
      },
      setSprinkle(share: number, gain: number) {
        fakes.state.sprinkle = [share, gain];
      },
    };
  },
}));

const { createRuntime, loadSkyCatalogue } = await import("./index");

const { state, PUSH } = fakes;
const { story } = state;
const SETTLE_STEPS = 90;
const settle = (reseat: number[] = []) => [
  ...reseat,
  ...Array<number>(SETTLE_STEPS).fill(0),
];

function mount(
  backend: Backend = "webgpu",
  width = 1000,
  height = 500,
  look: FieldLook = "halftone",
) {
  const size = { width, height };
  const canvas = document.createElement("canvas");
  Object.defineProperty(canvas, "clientWidth", { get: () => size.width });
  Object.defineProperty(canvas, "clientHeight", { get: () => size.height });

  const onFrame = vi.fn<RuntimeOptions["onFrame"]>();
  const onLost = vi.fn<RuntimeOptions["onLost"]>();
  const options: RuntimeOptions = {
    canvas,
    backend,
    particleCount: { webgpu: 1000, webgl2: 250 },
    look,
    onFrame,
    onLost,
  };

  const resizeTo = (nextWidth: number, nextHeight: number) => {
    size.width = nextWidth;
    size.height = nextHeight;
    state.resize();
  };

  return { options, onFrame, onLost, resizeTo };
}

const count = (entry: string) =>
  state.log.filter((line) => line === entry).length;

/**
 * A flat pass card centred at x: 0.3 of the screen wide and 0.8 high, so
 * 150 by 200 CSS px on the 1000 by 500 canvas mount() makes by default.
 */
function flatCard(pass: PassId, x: number): PassCard {
  return {
    pass,
    corners: [
      { x: x - 0.15, y: 0.4 },
      { x: x + 0.15, y: 0.4 },
      { x: x + 0.15, y: -0.4 },
      { x: x - 0.15, y: -0.4 },
    ],
  };
}

/** One flat card of every pass, side by side. */
const ALL_CARDS = PASSES.map((pass, index) =>
  flatCard(pass, -0.8 + index * 0.4),
);

const drawnPasses = () =>
  state.passRenders.map((cards) => cards.map((card) => card.pass));

/**
 * Lets the microtask run that settles a calm field once for the commands of
 * the task before it (runtime/index.ts, payStill).
 */
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", fakes.ResizeObserver);
});

afterEach(() => {
  vi.unstubAllGlobals();
  state.log.length = 0;
  state.computes.length = 0;
  state.pushes.length = 0;
  state.pointerStrength.value = 0;
  state.pointerAt = [0, 0];
  state.reseat.value = 0;
  state.stepSeconds.value = 0;
  for (const entry of Object.values(story)) {
    if (typeof entry.value === "number") entry.value = 0;
    else entry.value.set(0, 0);
  }
  story.release.value = 1;
  story.rankScale.value = Math.SQRT1_2;
  story.noiseLevel.value = 1;
  story.shapeScaleFrom.value = 1;
  story.shapeScaleTo.value = 1;
  state.flows.length = 0;
  state.resetFlows = 0;
  state.eggs.length = 0;
  state.strands.length = 0;
  state.applied.length = 0;
  state.drawOffset = [0, 0];
  state.swirl = 0;
  state.sprinkle = [0, 0];
  state.grids.length = 0;
  state.halftoneWorks = true;
  state.halftones.length = 0;
  state.velocityAsked.length = 0;
  state.passesBuilt.length = 0;
  state.passWarms = 0;
  state.passRenders.length = 0;
  state.focus.length = 0;
  state.light.value = 1;
  state.textures.length = 0;
  state.skyUpdates.length = 0;
  state.simulationAtlas.length = 0;
  state.packs = 0;
  state.carrySteps.length = 0;
  state.carryTargets.length = 0;
  state.titlePoints = [];
  fakes.carry.rest();
  fakes.carry.length.value = 1;
  fakes.carry.centre.value.set(0, 0);
  fakes.carry.far.value = 1;
  fakes.carry.pixel.value = 0;
  state.delta = 1 / 60;
  state.rendererOptions.length = 0;
  state.isWebGL = false;
  state.lostDuringInit = false;
  state.renderThrows = false;
  state.computeThrows = false;
  state.throwingPart = "";
  state.loop = null;
  state.timerResets = 0;
});

describe("the backend that is live", () => {
  test("REQ-ENG-08 a renderer that came back on WebGL2 is reported as webgl2, with that count", async () => {
    state.isWebGL = true;
    const { options } = mount("webgpu");

    const runtime = await createRuntime(options);

    expect(runtime.backend).toBe("webgl2");
    expect(runtime.particleCount).toBe(250);
  });

  test.each([
    ["webgl2", true],
    ["webgpu", false],
  ] satisfies [Backend, boolean][])(
    "REQ-ENG-05 a request for %s builds the renderer with forceWebGL %s",
    async (backend, forced) => {
      const { options } = mount(backend);

      await createRuntime(options);

      expect(state.rendererOptions).toHaveLength(1);
      expect(state.rendererOptions[0]?.forceWebGL).toBe(forced);
    },
  );

  test("REQ-ENG-08 a device lost while the renderer starts rejects and disposes the renderer", async () => {
    state.lostDuringInit = true;
    const { options, onLost } = mount();

    await expect(createRuntime(options)).rejects.toThrow("lost while starting");

    expect(count("renderer dispose")).toBe(1);
    expect(onLost).not.toHaveBeenCalled();
  });
});

describe("loss and failure", () => {
  test("REQ-ENG-08 a lost device stops the loop and is reported once, after three's own handler", async () => {
    const { options, onLost } = mount();
    const runtime = await createRuntime(options);
    runtime.run();

    state.lose("the device is gone");
    state.lose("the device is gone again");

    expect(state.log).toContain("three marks lost: the device is gone");
    expect(state.loop).toBeNull();
    expect(onLost).toHaveBeenCalledTimes(1);
    expect(onLost).toHaveBeenCalledWith("the device is gone");

    runtime.run();
    expect(state.loop).toBeNull();
  });

  test("REQ-ENG-08 a throw inside the frame loop stops the loop and is reported once as a loss", async () => {
    const { options, onFrame, onLost } = mount();
    const runtime = await createRuntime(options);
    runtime.run();
    const loop = state.loop;
    expect(loop).not.toBeNull();

    state.renderThrows = true;
    expect(() => loop?.(16)).not.toThrow();
    // three may still hold the callback for one more frame.
    expect(() => loop?.(32)).not.toThrow();

    expect(state.loop).toBeNull();
    expect(onLost).toHaveBeenCalledTimes(1);
    expect(onLost).toHaveBeenCalledWith("render broke");
    expect(onFrame).not.toHaveBeenCalled();
  });

  test("REQ-ENG-03 onFrame reports the time between drawn frames, never the first one after run", async () => {
    const { options, onFrame } = mount();
    const runtime = await createRuntime(options);

    runtime.run();
    state.loop?.(100);
    expect(onFrame).not.toHaveBeenCalled();
    state.loop?.(116);
    expect(onFrame).toHaveBeenLastCalledWith(16);

    runtime.pause();
    runtime.run();
    state.loop?.(5000);
    expect(onFrame).toHaveBeenCalledTimes(1);
  });
});

describe("the step", () => {
  test("REQ-ENG-07 a step is never longer than a thirtieth of a second and never negative", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.run();

    state.delta = 5;
    state.loop?.(16);
    expect(state.stepSeconds.value).toBe(1 / 30);

    state.delta = -1;
    state.loop?.(32);
    expect(state.stepSeconds.value).toBe(0);

    state.delta = 1 / 120;
    state.loop?.(48);
    expect(state.stepSeconds.value).toBe(1 / 120);
  });
});

describe("the story", () => {
  test("REQ-SCR-01 REQ-SCR-07 setStory aims the field at each chapter's own targets", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);

    // The field chapter: the mark morphing into the wordmark (atlas rows 0
    // and 1).
    runtime.setStory("bloom", 0.6);
    expect(story.shapeWeight.value).toBe(1);
    expect(story.shapeFrom.value).toBe(0);
    expect(story.shapeTo.value).toBe(1);

    // The work shapes follow the mark and the wordmark in the atlas.
    runtime.setStory("work", 2.5 / WORK_SHAPES.length);
    expect(story.shapeWeight.value).toBe(1);
    expect(story.shapeFrom.value).toBe(2 + 2);
    expect(story.shapeMix.value).toBe(0);

    // The making-of with no frame sent: the ambient flow.
    runtime.setStory("making-of", 0.5);
    expect(story.shapeWeight.value).toBe(0);
    expect(story.sheetWeight.value).toBe(0);

    runtime.setStory("about", 0.5);
    expect(story.strandsWeight.value).toBe(1);

    runtime.setStory("contact", 0.5);
    expect(story.strandsWeight.value).toBe(0);
    expect(story.skyWeight.value).toBe(1);
    expect(story.noiseLevel.value).toBeLessThan(1);
  });

  test("REQ-SCR-07 a chapter's targets reach the simulation through applyTargets, with the atlas's own rows", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);

    runtime.setStory("bloom", 0.6);
    // The logo's band is the atlas's first, the wordmark's the second.
    expect(story.shapeFrom.value).toBe(0);
    expect(story.shapeTo.value).toBe(1);
    runtime.setStory("about", 0.5);

    expect(state.applied).toHaveLength(2);
    expect(state.applied[0]).toMatchObject({
      shapeFrom: "logo",
      shapeTo: "wordmark",
    });
    expect(state.applied[1]).toMatchObject({ strands: 1, shape: 0 });
  });

  test("REQ-SCR-01 shapes are sized for the frame they are in, and again when it changes shape", async () => {
    const { options, resizeTo } = mount("webgpu", 1000, 500);
    const runtime = await createRuntime(options);
    runtime.setStory("bloom", 0.6);

    // The field chapter forms in the middle 0.8 of the frame (story.ts,
    // BLOOM_STAGE). Half frame 2 by 1, so a stage of 1.6 by 0.8, and a
    // square box of half side 1: the height binds.
    expect(story.shapeScaleFrom.value).toBeCloseTo(0.8 * 0.8);
    resizeTo(800, 1000);
    // Half frame 0.8 by 1, not narrow: now the width binds, a stage of
    // 0.64 by 0.8.
    expect(story.shapeScaleFrom.value).toBeCloseTo(0.64 * 0.8);
    expect(story.shapeScaleTo.value).toBeCloseTo(0.64 * 0.8);
    // A narrow frame forms across the whole width (story.ts,
    // NARROW_BLOOM_STAGE): half frame 0.5 by 1.
    resizeTo(400, 800);
    expect(story.shapeScaleFrom.value).toBeCloseTo(0.5 * 0.8);
  });

  test("REQ-SCR-05 a story sent before the field has stepped starts the field on its targets, with no glide", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);

    runtime.setStory("hero", 0);
    expect(story.release.value).toBe(0);

    runtime.run();
    state.loop?.(16);
    // The first step seats every particle on its target, then steps on.
    expect(state.computes).toEqual([1, 0]);
    expect(state.reseat.value).toBe(0);
  });

  test("REQ-TIER-01 REQ-SCR-05 a field that ran with no story, as the probe runs it, starts on the first story it hears with one reseat step", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.run();
    for (let frame = 0; frame < 5; frame += 1) state.loop?.(16 * frame);
    // The probe's load: the ambient field, every particle released.
    expect(story.release.value).toBe(1);
    expect(state.computes).not.toContain(1);
    state.computes.length = 0;

    runtime.setStory("hero", 0);
    expect(story.release.value).toBe(0);
    state.loop?.(96);
    expect(state.computes).toEqual([1, 0]);
    expect(state.reseat.value).toBe(0);

    // The chapters after the first glide as before.
    runtime.setStory("work", 1);
    state.loop?.(112);
    expect(state.computes).toEqual([1, 0, 0]);
    expect(story.release.value).toBeGreaterThan(0);
    expect(story.release.value).toBeLessThan(1);
  });

  test("REQ-SCR-05 a later chapter glides there: the release and the camera follow over time, never in one jump", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.setStory("hero", 0);
    runtime.run();
    state.loop?.(16);

    runtime.setStory("work", 1);
    expect(story.release.value).toBe(0);
    const pushed = state.focus.length;

    state.loop?.(32);
    const release = story.release.value;
    expect(release).toBeGreaterThan(0);
    expect(release).toBeLessThan(1);
    const depth = state.focus.at(-1) ?? 0;
    expect(state.focus.length).toBeGreaterThan(pushed);
    expect(depth).toBeLessThan(0);
    expect(depth).toBeGreaterThan(-1.6);

    for (let frame = 0; frame < 600; frame += 1) state.loop?.(48 + frame);
    expect(story.release.value).toBeCloseTo(1, 3);
    expect(state.focus.at(-1)).toBeCloseTo(-1.6, 3);
    // No new seat: the particles fly there with their own inertia.
    expect(state.computes.filter((value) => value === 1)).toHaveLength(1);
  });

  test.each(["soft", "halftone"] satisfies FieldLook[])(
    "REQ-A11Y-06 a formation dims each particle toward the share of the frame it packs into, over time (%s)",
    async (look) => {
      const { options } = mount("webgpu", 1000, 500, look);
      const runtime = await createRuntime(options);
      // The hero forms nothing: every particle at its full light.
      runtime.setStory("hero", 0);
      runtime.run();
      state.loop?.(16);
      expect(state.light.value).toBe(1);

      runtime.setStory("bloom", 0.6);
      state.loop?.(32);
      const dimming = state.light.value;
      expect(dimming).toBeLessThan(1);
      for (let frame = 0; frame < 600; frame += 1) state.loop?.(48 + frame);
      expect(state.light.value).toBeLessThan(dimming);
      expect(state.light.value).toBeGreaterThan(0);
    },
  );

  test("REQ-A11Y-06 a formation's light comes from the look's own rule, the halftone's and the soft look's two values", async () => {
    const lights: number[] = [];
    for (const look of ["soft", "halftone"] satisfies FieldLook[]) {
      const { options } = mount("webgpu", 1000, 500, look);
      const runtime = await createRuntime(options);
      runtime.setStory("bloom", 0.6);
      lights.push(state.light.value);
      await runtime.dispose();
    }
    const [soft, halftone] = lights;
    expect(soft).toBeLessThan(1);
    expect(halftone).toBeLessThan(1);
    // Two rules, two values: soft formedLight, halftone halftoneLight.
    expect(halftone).not.toBeCloseTo(soft ?? 0, 3);
  });

  test("REQ-A11Y-03 the hero's dot breathes while the field runs and is at rest in a still", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.setStory("hero", 0);

    await runtime.drawStill();
    expect(story.pulse.value).toBe(0);

    runtime.run();
    for (let frame = 0; frame < 40; frame += 1) state.loop?.(16 * frame);
    expect(story.pulse.value).not.toBe(0);
    expect(Math.abs(story.pulse.value)).toBeLessThanOrEqual(1);
  });
});

describe("the calm story", () => {
  test("REQ-A11Y-03 a calm field is settled and drawn again for a new chapter or a new study only, never for a scroll inside one", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.setStory("work", 0.1);
    await runtime.drawStill();
    expect(state.computes).toEqual(settle([1]));
    expect(count("render")).toBe(1);
    state.computes.length = 0;

    runtime.setStory("work", 0.15);
    await settled();
    expect(state.computes).toEqual([]);
    expect(count("render")).toBe(1);

    // The second of the three studies: its shape follows the mark and the
    // wordmark in the atlas.
    runtime.setStory("work", 0.4);
    // Aimed at once, settled and drawn once the task's commands are in.
    expect(story.shapeFrom.value).toBe(2 + 1);
    expect(state.computes).toEqual([]);
    await settled();
    expect(state.computes).toEqual(settle());
    expect(count("render")).toBe(2);

    runtime.setStory("about", 0.1);
    await settled();
    expect(state.computes).toEqual(settle(settle()));
    expect(count("render")).toBe(3);
    expect(story.strandsWeight.value).toBe(1);

    runtime.setStory("about", 0.95);
    await settled();
    expect(state.computes).toHaveLength(SETTLE_STEPS * 2);
    expect(count("render")).toBe(3);
    expect(state.loop).toBeNull();
  });

  test("REQ-A11Y-03 REQ-PERF-06 a still is drawn at the screen's own ratio, whatever slow frames had lowered the running field to", async () => {
    const { options } = mount("webgpu", 1000, 500);
    const runtime = await createRuntime(options);
    const sizes = () => state.log.filter((line) => line.startsWith("size "));
    runtime.setStory("hero", 0);
    const own = sizes().at(-1);
    runtime.run();
    for (let frame = 0; frame < 40; frame += 1) state.loop?.(30 * frame);
    const lowered = sizes().at(-1);
    expect(lowered).not.toBe(own);

    runtime.pause();
    await runtime.drawStill();
    expect(sizes().at(-1)).toBe(own);

    // The running field goes on from the ratio its own frames had led to.
    runtime.run();
    state.loop?.(5000);
    expect(sizes().at(-1)).toBe(lowered);
  });

  test("REQ-A11Y-03 a stage and a story sent together to a calm field settle it once and draw it once", async () => {
    const { options } = mount("webgpu", 1000, 500);
    const runtime = await createRuntime(options);
    const work = { x: 0.5, y: 0, halfWidth: 0.5, halfHeight: 0.5 };
    runtime.setStage({ work });
    runtime.setStory("work", 0.1);
    await runtime.drawStill();
    state.computes.length = 0;
    const renders = count("render");

    // The page sends the next row's frame, then the story that names it.
    runtime.setStage({ work: { ...work, y: 0.4 } });
    runtime.setStory("work", 0.5);
    expect(state.computes).toEqual([]);
    await settled();

    // One seat on the new stage and one settle toward the new study's
    // still: not a settle for the stage and another for the story.
    expect(state.computes).toEqual(settle([1]));
    expect(count("render")).toBe(renders + 1);
    expect(story.shapeCentre.value.y).toBeCloseTo(0.4);
    expect(story.shapeFrom.value).toBe(2 + 1);

    // Nothing more is owed.
    await settled();
    expect(state.computes).toEqual(settle([1]));
    expect(count("render")).toBe(renders + 1);
  });

  test("REQ-A11Y-03 a still drawn in the same task pays what the field owes, so it is not drawn twice", async () => {
    const { options } = mount("webgpu", 1000, 500);
    const runtime = await createRuntime(options);
    runtime.setStory("work", 0.1);
    await runtime.drawStill();
    state.computes.length = 0;
    const renders = count("render");

    runtime.setStory("about", 0.5);
    await runtime.drawStill();
    expect(count("render")).toBe(renders + 1);
    await settled();
    expect(count("render")).toBe(renders + 1);
    expect(state.computes).toEqual(settle());
  });

  test("REQ-A11Y-03 the calm still is the chapter at its fullest, not where the scroll stood", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.setStory("bloom", 0.05);
    await runtime.drawStill();

    expect(story.release.value).toBe(1);
    expect(story.shapeWeight.value).toBe(1);
  });

  test("REQ-A11Y-03 a running field turned calm is settled toward its chapter's still before the frame is drawn", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.setStory("bloom", 0.2);
    runtime.run();
    for (let frame = 0; frame < 5; frame += 1) state.loop?.(16 * frame);
    runtime.pause();
    state.computes.length = 0;
    state.log.length = 0;

    await runtime.drawStill();

    expect(state.computes).toEqual(settle());
    expect(count("render")).toBe(1);
    expect(story.shapeWeight.value).toBe(1);
  });

  test("REQ-A11Y-04 leaving calm aims the field back at where the page is, and it glides there", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.setStory("work", 0.02);
    await runtime.drawStill();
    expect(story.shapeWeight.value).toBe(1);

    runtime.run();
    // The very edge of the chapter: the formation lets go.
    expect(story.shapeWeight.value).toBeLessThan(0.5);
    // The one reseat is the still's own; the frames that follow glide.
    for (let frame = 0; frame < 5; frame += 1) state.loop?.(16 * frame);
    expect(state.computes.filter((value) => value === 1)).toHaveLength(1);
  });

  test("REQ-A11Y-03 REQ-A11Y-04 a still is settled with no pointer push, even while the page still holds the pointer, and the kept pointer pushes again when the field runs", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.setStory("bloom", 0.2);
    runtime.run();
    runtime.setPointer(0.25, -0.5, true);
    for (let frame = 0; frame < 5; frame += 1) state.loop?.(16 * frame);
    expect(state.pushes.at(-1)).toBe(PUSH);
    runtime.pause();
    state.pushes.length = 0;

    // Calm freezes the field before the page lets go of the pointer.
    await runtime.drawStill();

    expect(state.pushes).toEqual(Array<number>(SETTLE_STEPS).fill(0));
    expect(state.pointerStrength.value).toBe(0);

    runtime.run();
    expect(state.pointerStrength.value).toBe(PUSH);
    expect(state.pointerAt).toEqual([0.25, -0.5]);
    state.pushes.length = 0;
    state.loop?.(200);
    expect(state.pushes).toEqual([PUSH]);
  });

  test("REQ-A11Y-03 a calm field settled again for a new chapter or a new frame shape feels no pointer push", async () => {
    const { options, resizeTo } = mount("webgpu", 1000, 500);
    const runtime = await createRuntime(options);
    runtime.setStory("hero", 0);
    await runtime.drawStill();

    runtime.setPointer(0.25, -0.5, true);
    expect(state.pointerStrength.value).toBe(0);
    state.pushes.length = 0;

    runtime.setStory("about", 0.5);
    await settled();
    resizeTo(500, 1000);

    // A new chapter's settle, then a seat and a settle for the new shape.
    expect(state.pushes).toEqual(Array<number>(SETTLE_STEPS * 2 + 1).fill(0));
    expect(count("render")).toBe(3);

    runtime.run();
    expect(state.pointerStrength.value).toBe(PUSH);
  });

  test("REQ-ENG-07 a calm field whose canvas is hidden is settled for a new chapter and drawn when it is shown again", async () => {
    const { options, resizeTo } = mount("webgpu", 1000, 500);
    const runtime = await createRuntime(options);
    runtime.setStory("hero", 0);
    await runtime.drawStill();
    resizeTo(0, 0);
    state.computes.length = 0;

    runtime.setStory("contact", 0.5);
    await settled();
    expect(state.computes).toEqual(settle());
    expect(count("render")).toBe(1);

    resizeTo(1000, 500);
    expect(state.computes).toHaveLength(SETTLE_STEPS);
    expect(count("render")).toBe(2);
  });

  test("REQ-ENG-08 a throw while a calm field is drawn again for a new chapter is reported once as a loss, and nothing throws to the caller", async () => {
    const { options, onLost } = mount();
    const runtime = await createRuntime(options);
    runtime.setStory("hero", 0);
    await runtime.drawStill();

    state.computeThrows = true;
    expect(() => runtime.setStory("about", 0.5)).not.toThrow();
    await settled();
    expect(() => runtime.setStory("contact", 0.5)).not.toThrow();
    await settled();

    expect(onLost).toHaveBeenCalledTimes(1);
    expect(onLost).toHaveBeenCalledWith("compute broke");
  });
});

describe("the shapes atlas", () => {
  test("REQ-ENG-05 the shapes are packed once into one float texture, read without filtering or mipmaps, and handed to the simulation", async () => {
    const { options } = mount();
    await createRuntime(options);

    expect(state.packs).toBe(1);
    expect(state.textures).toHaveLength(1);
    const made = state.textures[0];
    expect(made).toMatchObject({
      width: 2,
      height: 2,
      format: "rgba",
      type: "float type",
    });
    expect(made?.texture).toMatchObject({
      minFilter: "nearest",
      magFilter: "nearest",
      generateMipmaps: false,
      needsUpdate: true,
    });
    expect(state.simulationAtlas).toEqual([made?.texture]);
  });
});

describe("teardown", () => {
  test("REQ-ENG-07 dispose stops the loop, frees every part and disposes the renderer last, once", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.run();
    state.log.length = 0;

    const first = runtime.dispose();
    const second = runtime.dispose();
    await Promise.all([first, second]);

    expect(second).toBe(first);
    expect(state.log).toEqual([
      "loop off",
      "update dispose",
      "material dispose",
      "velocity draw dispose",
      "halftone dispose",
      "passes dispose",
      "positions dispose",
      "velocities dispose",
      "seeds dispose",
      "carry targets dispose",
      "atlas dispose",
      "sky dispose",
      "timer dispose",
      "observer disconnect",
      "renderer dispose",
    ]);

    runtime.run();
    await runtime.drawStill();
    runtime.setStory("about", 0.5);
    runtime.setPasses([flatCard("final", 0)]);
    await settled();
    expect(state.log).not.toContain("loop on");
    expect(state.log).not.toContain("render");
    expect(state.log).not.toContain("passes render");
  });

  test.each([
    "material",
    "velocity draw",
    "halftone",
    "passes",
    "carry targets",
    "atlas",
    "sky",
  ])(
    "REQ-ENG-07 a part that cannot be freed (%s) does not keep the rest or the renderer alive",
    async (stuck) => {
      const { options } = mount();
      const runtime = await createRuntime(options);
      state.throwingPart = stuck;
      state.log.length = 0;

      await expect(runtime.dispose()).resolves.toBeUndefined();

      expect(state.log).toEqual(
        [
          "update dispose",
          "material dispose",
          "velocity draw dispose",
          "halftone dispose",
          "passes dispose",
          "positions dispose",
          "velocities dispose",
          "seeds dispose",
          "carry targets dispose",
          "atlas dispose",
          "sky dispose",
          "timer dispose",
          "observer disconnect",
          "renderer dispose",
        ].filter((line) => line !== `${stuck} dispose`),
      );
    },
  );
});

describe("the still frame", () => {
  test("REQ-A11Y-03 a still settles the field, draws one frame and starts no loop", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);

    await runtime.drawStill();

    expect(state.computes).toEqual(settle());
    expect(count("render")).toBe(1);
    expect(state.loop).toBeNull();

    await runtime.drawStill();
    expect(state.computes).toHaveLength(SETTLE_STEPS);
    expect(count("render")).toBe(2);
  });

  test("REQ-A11Y-03 a still keeps its particles through a small change of shape and is redrawn", async () => {
    const { options, resizeTo } = mount("webgpu", 1000, 500);
    const runtime = await createRuntime(options);
    await runtime.drawStill();

    resizeTo(1000, 520);

    expect(state.computes).toHaveLength(SETTLE_STEPS);
    expect(count("render")).toBe(2);
  });

  test("REQ-A11Y-03 a still whose frame changes shape is seated on its targets and settled again", async () => {
    const { options, resizeTo } = mount("webgpu", 500, 1000);
    const runtime = await createRuntime(options);
    await runtime.drawStill();
    state.computes.length = 0;

    resizeTo(1000, 500);

    expect(state.log).toContain("aspect 2");
    expect(state.computes).toEqual(settle([1]));
    expect(state.reseat.value).toBe(0);
    expect(count("render")).toBe(2);
  });

  test("REQ-ENG-07 a running field is redrawn after a resize and is never reseated", async () => {
    const { options, resizeTo } = mount("webgpu", 500, 1000);
    const runtime = await createRuntime(options);
    runtime.run();
    state.loop?.(16);
    state.computes.length = 0;

    resizeTo(1000, 500);

    expect(state.computes).toEqual([]);
    expect(count("render")).toBe(2);

    // The loop has followed the new shape, so freezing it now keeps it.
    state.loop?.(32);
    runtime.pause();
    await runtime.drawStill();
    expect(state.computes).not.toContain(1);
  });

  test("REQ-ENG-07 an unchanged size is not applied twice", async () => {
    const { options, resizeTo } = mount("webgpu", 1000, 500);
    const runtime = await createRuntime(options);
    await runtime.drawStill();

    resizeTo(1000, 500);

    expect(count("size 1000 500 1")).toBe(1);
    expect(count("render")).toBe(1);
  });
});

describe("a canvas with no size", () => {
  const sizeCalls = () => state.log.filter((line) => line.startsWith("size "));

  test("REQ-ENG-07 a calm field whose canvas is hidden keeps its buffer and its seat, and is drawn once when it is shown again", async () => {
    const { options, resizeTo } = mount("webgpu", 1000, 500);
    const runtime = await createRuntime(options);
    await runtime.drawStill();

    resizeTo(0, 0);

    expect(sizeCalls()).toEqual(["size 1000 500 1"]);
    expect(count("render")).toBe(1);

    resizeTo(1000, 500);

    expect(sizeCalls()).toEqual(["size 1000 500 1"]);
    expect(state.computes).toEqual(settle());
    expect(count("render")).toBe(2);
  });

  test("REQ-ENG-07 a paused field is drawn once when its canvas is shown again, and a running one is left to its loop", async () => {
    const { options, resizeTo } = mount("webgpu", 1000, 500);
    const runtime = await createRuntime(options);
    runtime.run();
    state.loop?.(16);

    resizeTo(0, 500);
    resizeTo(1000, 500);
    expect(count("render")).toBe(1);

    runtime.pause();
    resizeTo(1000, 0);
    resizeTo(1000, 500);

    expect(sizeCalls()).toEqual(["size 1000 500 1"]);
    expect(state.computes).toEqual([0]);
    expect(count("render")).toBe(2);
  });

  test("REQ-ENG-07 a runtime built on a hidden canvas starts with a buffer of one pixel and takes the real size later", async () => {
    const { options, resizeTo } = mount("webgpu", 0, 0);
    await createRuntime(options);

    resizeTo(0, 0);
    expect(sizeCalls()).toEqual(["size 1 1 1"]);

    resizeTo(1000, 500);
    expect(sizeCalls()).toEqual(["size 1 1 1", "size 1000 500 1"]);
    expect(count("render")).toBe(0);
  });
});

describe("the stage", () => {
  // At 1000 by 500 the fake view is a half frame of 2 by 1.
  const stages = {
    hero: { x: 0, y: -0.5, halfWidth: 0, halfHeight: 0 },
    work: { x: 0.5, y: 0, halfWidth: 0.5, halfHeight: 0.5 },
  };

  test("REQ-SCR-01 REQ-SCR-07 the dot sits at the hero's stage at the page's top, and study shapes form inside the work stage, from the first story", async () => {
    const { options } = mount("webgpu", 1000, 500);
    const runtime = await createRuntime(options);
    runtime.setStage(stages);
    runtime.setStory("hero", 0);

    expect(story.dotCentre.value.x).toBeCloseTo(0);
    expect(story.dotCentre.value.y).toBeCloseTo(-0.5);
    expect(story.dotSwell.value).toBe(1);
    // The bloom ranks homes from the dot in the seeds' square.
    expect(story.dotSeed.value.y).toBeCloseTo(-0.5 / 1.1);
    expect(story.rankScale.value).toBeCloseTo(1 / Math.hypot(1, 1 + 0.5 / 1.1));

    // The field has not stepped yet, so the next story is seated at once.
    runtime.setStory("work", 0.1);
    expect(story.shapeCentre.value.x).toBeCloseTo(1);
    expect(story.shapeCentre.value.y).toBeCloseTo(0);
    // A stage of half 1 by 0.5 and a square box of half side 1.
    expect(story.shapeScaleFrom.value).toBeCloseTo(0.4);
    // Past the hero the dot has glided to the middle, at its full swell.
    expect(story.dotCentre.value.x).toBeCloseTo(0);
    expect(story.dotCentre.value.y).toBeCloseTo(0);
    expect(story.dotSwell.value).toBe(DOT_SWELL);

    // The field chapter forms in its own middle stage, 0.8 of the frame.
    runtime.setStory("bloom", 0.6);
    expect(story.shapeScaleFrom.value).toBeCloseTo(0.8 * 0.8);
  });

  test("REQ-SCR-05 a new stage on a running field glides there over a few frames", async () => {
    const { options } = mount("webgpu", 1000, 500);
    const runtime = await createRuntime(options);
    runtime.setStage(stages);
    runtime.setStory("work", 0.5);
    runtime.run();
    state.loop?.(0);
    state.loop?.(16);
    expect(story.shapeCentre.value.x).toBeCloseTo(1);

    runtime.setStage({ ...stages, work: { ...stages.work, x: -0.5 } });
    state.loop?.(32);
    const moved = story.shapeCentre.value.x;
    expect(moved).toBeLessThan(1);
    expect(moved).toBeGreaterThan(-1);
    for (let frame = 3; frame < 300; frame += 1) state.loop?.(16 * frame);
    expect(story.shapeCentre.value.x).toBeCloseTo(-1, 2);
  });

  test("REQ-A11Y-03 a calm field is put on its new stage and drawn again once", async () => {
    const { options } = mount("webgpu", 1000, 500);
    const runtime = await createRuntime(options);
    runtime.setStory("work", 0.5);
    await runtime.drawStill();
    const renders = count("render");
    state.computes.length = 0;

    runtime.setStage(stages);
    await settled();
    expect(count("render")).toBe(renders + 1);
    expect(state.computes).toEqual(settle([1]));
    expect(story.shapeCentre.value.x).toBeCloseTo(1);
  });

  test("REQ-SCR-07 on a narrow frame the field chapter forms across the whole width", async () => {
    // 400 by 800: half a frame of 0.5 by 1, under NARROW_ASPECT.
    const { options } = mount("webgpu", 400, 800);
    const runtime = await createRuntime(options);
    runtime.setStory("bloom", 0.6);
    // The whole width (0.5) at SHAPE_FIT, against 0.8 of it on a wide frame.
    expect(story.shapeScaleFrom.value).toBeCloseTo(0.5 * 0.8);
  });
});

describe("the making-of's frame", () => {
  // At 1000 by 500 the fake view is a half frame of 2 by 1, so this face is
  // centred at (0.4, -0.1) with halves of 0.32 by 0.4 at the focus plane.
  const card = { x: 0.2, y: -0.1, halfWidth: 0.16, halfHeight: 0.4 };

  test("REQ-ENG-09 REQ-SCR-01 the making-of forms the T7 mark, whole, inside the pass viewer's frame, and is the ambient flow while no frame is sent", async () => {
    const { options } = mount("webgpu", 1000, 500);
    const runtime = await createRuntime(options);
    runtime.setStage({ "making-of": card });
    runtime.setStory("making-of", 0.5);

    expect(story.shapeWeight.value).toBe(1);
    // The mark is the atlas's first row, morphing into nothing else.
    expect(story.shapeFrom.value).toBe(0);
    expect(story.shapeTo.value).toBe(0);
    expect(story.shapeMix.value).toBe(0);
    expect(story.keep.value).toBe(0);
    expect(story.sheetWeight.value).toBe(0);
    expect(story.shapeCentre.value.x).toBeCloseTo(0.4);
    expect(story.shapeCentre.value.y).toBeCloseTo(-0.1);
    // A square box of half side 1 inside halves of 0.32 by 0.4.
    expect(story.shapeScaleFrom.value).toBeCloseTo(0.32 * 0.8);

    runtime.run();
    for (let frame = 0; frame < 60; frame += 1) state.loop?.(16 * frame);

    // The viewer leaves the screen: the mark lets go into the flow.
    runtime.setStage({});
    for (let frame = 60; frame < 120; frame += 1) state.loop?.(16 * frame);
    expect(story.shapeWeight.value).toBe(0);
    expect(state.applied.at(-1)).toMatchObject({ shape: 0 });
    // A card reaches the middle again: the mark forms in it again.
    runtime.setStage({ "making-of": card });
    expect(story.shapeWeight.value).toBe(1);
    // No seat: the particles fly there with their own inertia, gathered
    // from the flow into the card, with nothing drawn ahead of them.
    expect(state.computes.filter((value) => value === 1)).toHaveLength(1);
    state.loop?.(16 * 120);
    expect(story.shapeCentre.value.x).toBeCloseTo(0.4, 6);
    expect(Math.abs(state.drawOffset[0])).toBeLessThan(0.01);
    expect(Math.abs(state.drawOffset[1])).toBeLessThan(0.01);
  });

  test("REQ-ENG-09 REQ-SCR-05 coming into the making-of with its card already in the middle gathers the mark in the card, never glided in from the last study's frame", async () => {
    const { options } = mount("webgpu", 1000, 500);
    const runtime = await createRuntime(options);
    const frame = { x: -0.5, y: 0.3, halfWidth: 0.3, halfHeight: 0.3 };
    runtime.setStage({ work: frame });
    runtime.setStory("work", 0.9);
    runtime.run();
    for (let at = 0; at < 30; at += 1) state.loop?.(16 * at);
    expect(story.shapeCentre.value.x).toBeLessThan(0);

    runtime.setStage({ work: frame, "making-of": card });
    runtime.setStory("making-of", 0.5);
    state.loop?.(16 * 30);
    // At the card from the first frame, with nothing drawn ahead.
    expect(story.shapeCentre.value.x).toBeCloseTo(0.4, 6);
    expect(story.shapeCentre.value.y).toBeCloseTo(-0.1, 6);
    expect(Math.abs(state.drawOffset[0])).toBeLessThan(0.01);
    expect(Math.abs(state.drawOffset[1])).toBeLessThan(0.01);
  });

  /** The mark, whole, in its frame; at is the time of the last frame run. */
  async function standing() {
    const { options } = mount("webgpu", 1000, 500);
    const runtime = await createRuntime(options);
    runtime.setStage({ "making-of": card });
    runtime.setStory("making-of", 0.5);
    runtime.run();
    const clock = { at: 0 };
    const play = (frames: number, each?: (frame: number) => void) => {
      for (let frame = 0; frame < frames; frame += 1) {
        each?.(frame);
        clock.at += 16;
        state.loop?.(clock.at);
      }
    };
    play(300);
    return { runtime, play };
  }

  test("REQ-ENG-09 REQ-SCR-05 a frame that leaves while the page scrolls takes its mark with it: the draw ahead never drops in one frame, and the mark lets go over about a second before the flow has every particle", async () => {
    const { runtime, play } = await standing();
    // A steady scroll, as fast as a wheel turns the page.
    let y = card.y;
    play(20, () => {
      y += 0.03;
      runtime.setStage({ "making-of": { ...card, y } });
    });
    const ahead = state.drawOffset[1];
    expect(ahead).toBeGreaterThan(0.1);
    expect(story.shapeLoose.value).toBe(0);

    // It leaves: still the mark, on its frame, no particle dropped.
    const loose: number[] = [];
    play(20, () => {
      y += 0.03;
      runtime.setStage({ "making-of": { ...card, y, leaving: true } });
      const before = state.drawOffset[1];
      expect(story.shapeWeight.value).toBe(1);
      expect(story.shapeCentre.value.y).toBeCloseTo(y - 0.03, 6);
      expect(before).toBeGreaterThan(0.1);
      loose.push(story.shapeLoose.value);
    });
    expect(loose.every((value, at) => at === 0 || value > loose[at - 1]!)).toBe(
      true,
    );
    // Past the screen's edge with its frame, not held at it.
    expect(y).toBeGreaterThan(1);
    expect(story.shapeCentre.value.y).toBeCloseTo(y, 6);

    const left = Math.ceil((MARK_LET_GO_SECONDS * 1000) / 16) - 20;
    play(left - 3);
    expect(story.shapeWeight.value).toBe(1);
    expect(story.shapeLoose.value).toBeGreaterThan(0.9);
    play(6);
    expect(story.shapeWeight.value).toBe(0);
    expect(story.shapeLoose.value).toBe(0);
    expect(state.applied.at(-1)).toMatchObject({ shape: 0 });
  });

  test("REQ-ENG-09 the chapter the page goes on to waits for the mark to let go, then has the field; a frame gone from the screen lets go sooner", async () => {
    const { runtime, play } = await standing();
    runtime.setStory("about", 0.5);
    play(10);
    expect(story.shapeWeight.value).toBe(1);
    expect(story.strandsWeight.value).toBe(0);
    runtime.setStage({});
    play(Math.ceil((MARK_LET_GO_AWAY_SECONDS * 1000) / 16));
    expect(story.shapeWeight.value).toBe(0);
    expect(story.strandsWeight.value).toBe(1);
  });

  test("REQ-ENG-09 a frame that comes back while its mark lets go takes it back from there, with no jump, and it is whole again", async () => {
    const { runtime, play } = await standing();
    runtime.setStage({ "making-of": { ...card, leaving: true } });
    play(30);
    const loose = story.shapeLoose.value;
    expect(loose).toBeGreaterThan(0.3);
    runtime.setStage({ "making-of": card });
    play(1);
    expect(story.shapeLoose.value).toBeLessThan(loose);
    expect(story.shapeLoose.value).toBeGreaterThan(loose - 0.1);
    play(30);
    expect(story.shapeLoose.value).toBe(0);
    expect(story.shapeWeight.value).toBe(1);
    play(200);
    expect(story.shapeWeight.value).toBe(1);
  });

  test("REQ-ENG-09 REQ-NAV-05 REQ-MOT-02 REQ-A11Y-03 an egg, a carry and calm each drop the mark at once, never held by a mark letting go", async () => {
    const egg = await standing();
    egg.runtime.playEgg("gg");
    egg.runtime.setStage({ "making-of": { ...card, leaving: true } });
    expect(story.shapeWeight.value).toBe(0);

    for (const drop of [
      (runtime: Awaited<ReturnType<typeof standing>>["runtime"]) =>
        runtime.carry({ type: "scatter" }),
      (runtime: Awaited<ReturnType<typeof standing>>["runtime"]) =>
        void runtime.drawStill(),
    ]) {
      const { runtime, play } = await standing();
      runtime.setStage({ "making-of": { ...card, leaving: true } });
      play(10);
      expect(story.shapeLoose.value).toBeGreaterThan(0);
      drop(runtime);
      expect(story.shapeLoose.value).toBe(0);
      expect(story.shapeWeight.value).toBe(0);
    }
  });

  test("REQ-ENG-09 a making-of stage aims nothing in another chapter", async () => {
    const { options } = mount("webgpu", 1000, 500);
    const runtime = await createRuntime(options);
    runtime.setStory("about", 0.5);
    runtime.run();
    state.loop?.(16);
    const applied = state.applied.length;

    runtime.setStage({ "making-of": card });
    runtime.setStage({});
    expect(state.applied).toHaveLength(applied);
    expect(story.strandsWeight.value).toBe(1);
  });

  test("REQ-SCR-05 a making-of stage sent after the first story, before the field has stepped, seats the mark on its card at once", async () => {
    const { options } = mount("webgpu", 1000, 500);
    const runtime = await createRuntime(options);
    runtime.setStory("making-of", 0.5);
    expect(story.shapeWeight.value).toBe(0);

    runtime.setStage({ "making-of": card });
    expect(story.shapeWeight.value).toBe(1);
    expect(story.shapeCentre.value.x).toBeCloseTo(0.4);

    runtime.run();
    state.loop?.(16);
    expect(state.computes).toEqual([1, 0]);
    expect(story.shapeCentre.value.x).toBeCloseTo(0.4);
  });

  test("REQ-SCR-05 REQ-ENG-09 the mark rides with its frame, and a frame that jumps, by a flick or a new layout, takes it at once too, drawn ahead by the whole move while its particles catch up", async () => {
    const { options } = mount("webgpu", 1000, 500);
    const runtime = await createRuntime(options);
    runtime.setStage({ "making-of": card });
    runtime.setStory("making-of", 0.5);
    runtime.run();
    for (let frame = 0; frame < 300; frame += 1) state.loop?.(16 * frame);
    expect(story.shapeCentre.value.x).toBeCloseTo(0.4, 6);
    const applied = state.applied.length;

    // The frame moves by a fortieth of the screen: taken at once.
    runtime.setStage({ "making-of": { ...card, x: 0.25 } });
    state.loop?.(4816);
    expect(story.shapeCentre.value.x).toBeCloseTo(0.5, 6);
    // The particles have barely moved, so they are drawn ahead by the move.
    expect(state.drawOffset[0]).toBeGreaterThan(0.09);
    expect(state.drawOffset[0]).toBeLessThanOrEqual(0.1);

    // A fast flick, with the frame about a third of the screen away: the mark
    // is drawn there from that frame on, ahead of its particles.
    runtime.setStage({ "making-of": { ...card, x: -0.4 } });
    state.loop?.(4832);
    expect(story.shapeCentre.value.x).toBeCloseTo(-0.8, 6);
    expect(state.drawOffset[0]).toBeLessThan(-1.1);
    for (let frame = 0; frame < 300; frame += 1) {
      state.loop?.(4848 + 16 * frame);
    }
    expect(story.shapeCentre.value.x).toBeCloseTo(-0.8, 6);
    expect(Math.abs(state.drawOffset[0])).toBeLessThan(0.01);
    // A frame that moves changes where the mark forms, never what forms.
    expect(state.applied).toHaveLength(applied);
    expect(story.shapeWeight.value).toBe(1);
  });

  test("REQ-A11Y-03 REQ-ENG-09 a calm making-of is the ambient flow with no card in the middle, and is settled and drawn once when a card comes, moves or goes", async () => {
    const { options } = mount("webgpu", 1000, 500);
    const runtime = await createRuntime(options);
    runtime.setStory("making-of", 0.5);
    await runtime.drawStill();
    expect(story.shapeWeight.value).toBe(0);
    state.computes.length = 0;
    const renders = count("render");

    runtime.setStage({ "making-of": card });
    // Aimed at once, settled and drawn once the task's commands are in.
    expect(story.shapeWeight.value).toBe(1);
    expect(state.computes).toEqual([]);
    await settled();
    expect(state.computes).toEqual(settle([1]));
    expect(count("render")).toBe(renders + 1);
    expect(story.shapeCentre.value.x).toBeCloseTo(0.4);

    state.computes.length = 0;
    runtime.setStage({ "making-of": { ...card, x: 0.25 } });
    await settled();
    expect(state.computes).toEqual(settle([1]));
    expect(count("render")).toBe(renders + 2);
    expect(story.shapeCentre.value.x).toBeCloseTo(0.5);
    expect(story.shapeWeight.value).toBe(1);

    runtime.setStage({});
    await settled();
    expect(story.shapeWeight.value).toBe(0);
    expect(count("render")).toBe(renders + 3);
    expect(state.loop).toBeNull();
  });
});

describe("the look", () => {
  test("REQ-ENG-08 a device that cannot draw and blend a half-float target gets the soft field, never an empty one", async () => {
    state.halftoneWorks = false;
    const { options } = mount();
    const runtime = await createRuntime(options);

    expect(runtime.look).toBe("soft");
    expect(state.log).toContain("halftone check");
    expect(state.log).toContain("field soft");
    expect(state.halftones).toHaveLength(0);
    await runtime.drawStill();
    expect(count("render")).toBe(1);
    expect(state.log).not.toContain("halftone render");
  });

  test.each(["webgpu", "webgl2"] satisfies Backend[])(
    "REQ-ENG-05 REQ-ENG-08 where the start check passes on %s, the field is drawn through the halftone's passes",
    async (backend) => {
      state.isWebGL = backend === "webgl2";
      const { options } = mount(backend);
      const runtime = await createRuntime(options);

      expect(runtime.look).toBe("halftone");
      expect(state.log).toContain("field halftone");
      expect(state.log).toContain(`halftone for ${runtime.particleCount}`);
      // The check runs once the renderer has started, before the field.
      expect(state.log.indexOf("halftone check")).toBeLessThan(
        state.log.indexOf("field halftone"),
      );
      await runtime.drawStill();
      expect(count("halftone render")).toBe(1);
      expect(count("render")).toBe(1);
    },
  );

  test("REQ-ENG-09 REQ-PERF-06 the pass cards' pipelines are built once, in the background, at the field's first draw, and never on the soft look", async () => {
    const { options } = mount("webgpu");
    const runtime = await createRuntime(options);
    expect(state.passWarms).toBe(0);
    await runtime.drawStill();
    expect(state.passWarms).toBe(1);
    await runtime.drawStill();
    runtime.run();
    for (let frame = 0; frame < 5; frame += 1) state.loop?.(frame * 16);
    expect(state.passWarms).toBe(1);

    state.passWarms = 0;
    const soft = mount("webgpu", 1000, 500, "soft");
    const softRuntime = await createRuntime(soft.options);
    await softRuntime.drawStill();
    expect(state.passWarms).toBe(0);
  });

  test("REQ-ENG-08 a runtime asked for the soft look draws it without the check", async () => {
    const { options } = mount("webgpu", 1000, 500, "soft");
    const runtime = await createRuntime(options);

    expect(runtime.look).toBe("soft");
    expect(state.log).not.toContain("halftone check");
    expect(state.halftones).toHaveLength(0);
  });
});

describe("the halftone's grid", () => {
  test("REQ-PERF-06 the halftone is sized in 8 px cells from the CSS size, and keeps the same cells across the adaptive resolution's steps", async () => {
    const { options } = mount("webgpu", 1000, 500);
    const runtime = await createRuntime(options);
    const halftone = state.halftones[0];
    expect(halftone?.resizes).toEqual([[125, 63, 1]]);
    expect(state.grids.at(-1)).toMatchObject({ columns: 125, rows: 63 });

    // Frames of 30 ms, slower than the adaptive rule allows: the ratio
    // steps down, the buffer is sized again, and the cells stay.
    runtime.run();
    for (let frame = 0; frame < 40; frame += 1) state.loop?.(frame * 30);

    expect(state.log).toContain("size 1000 500 0.75");
    expect(halftone?.resizes.at(-1)).toEqual([125, 63, 0.75]);
    expect(state.grids.at(-1)).toMatchObject({ columns: 125, rows: 63 });

    // Lowering gained nothing, so the ratio goes back up, on the same cells.
    for (let frame = 40; frame < 400; frame += 1) state.loop?.(frame * 30);
    expect(halftone?.resizes).toEqual([
      [125, 63, 1],
      [125, 63, 0.75],
      [125, 63, 1],
    ]);
    expect(state.grids.at(-1)).toMatchObject({ columns: 125, rows: 63 });
  });

  test("REQ-PERF-06 the lit share of the backdrop is set from the particle count and the CSS size, and again on a resize", async () => {
    const { options, resizeTo } = mount("webgpu", 1000, 500);
    await createRuntime(options);
    const first = sprinkle(1000, 1000, 500, FLOW_SHARE);
    expect(state.sprinkle).toEqual([first.share, first.gain]);

    resizeTo(400, 800);
    const second = sprinkle(1000, 400, 800, FLOW_SHARE);
    expect(state.sprinkle).toEqual([second.share, second.gain]);
  });
});

describe("the hero dot and the work frame in the halftone", () => {
  const hero = { x: 0.5, y: -0.5, halfWidth: 0.25, halfHeight: 0.5 };

  test("REQ-SCR-07 the dot is drawn at the hero stage in CSS pixels, its halo's reach from the stage's halves, lit in the hero and gone once the bloom lets the field go", async () => {
    const { options } = mount("webgpu", 1000, 500);
    const runtime = await createRuntime(options);
    runtime.setStage({ hero });
    runtime.setStory("hero", 0);
    await runtime.drawStill();

    // Halves of 125 and 125 CSS px: a round halo takes 125.
    expect(state.halftones[0]?.hero).toEqual({
      x: 750,
      y: 375,
      reach: 125,
      light: 1,
      pulse: 0,
      swell: 1,
    });

    runtime.run();
    runtime.setStory("bloom", 0.6);
    for (let frame = 0; frame < 200; frame += 1) state.loop?.(16 * frame);
    expect(state.halftones[0]?.hero?.light).toBe(0);
  });

  test("REQ-SCR-01 the frame's lattice sits exactly on the work frame the page sends, moves with it at once, and shows only in the work chapter", async () => {
    const { options } = mount("webgpu", 1000, 500);
    const runtime = await createRuntime(options);
    const work = { x: 0.5, y: 0, halfWidth: 0.5, halfHeight: 0.5 };
    runtime.setStage({ work });
    runtime.setStory("work", 0.5);
    runtime.run();
    for (let frame = 0; frame < 200; frame += 1) state.loop?.(16 * frame);

    const record = state.halftones[0];
    expect(record?.frame).toMatchObject({
      x: 750,
      y: 250,
      halfWidth: 250,
      halfHeight: 125,
    });
    expect(record?.frame?.light).toBeGreaterThan(0.99);

    // The row moves up the screen: the lattice is on it in the next frame.
    runtime.setStage({ work: { ...work, y: 0.1 } });
    state.loop?.(3216);
    expect(record?.frame?.y).toBeCloseTo(225);

    runtime.setStory("about", 0.5);
    for (let frame = 0; frame < 200; frame += 1) {
      state.loop?.(3232 + 16 * frame);
    }
    expect(record?.frame?.light).toBeLessThan(0.01);
  });

  test("REQ-A11Y-06 D-146 a formed shape, a study's or the making-of's mark, and the contact sky's brightest stars turn their densest cells white; the about strands never do", async () => {
    const { options } = mount("webgpu", 1000, 500);
    const runtime = await createRuntime(options);
    const record = state.halftones[0];
    runtime.setStage({
      "making-of": { x: 0, y: 0, halfWidth: 0.16, halfHeight: 0.4 },
    });
    runtime.run();
    let time = 0;
    const settleFor = (chapter: ChapterId, progress: number) => {
      runtime.setStory(chapter, progress);
      for (let frame = 0; frame < 200; frame += 1) {
        time += 16;
        state.loop?.(time);
      }
      return record?.formed ?? Number.NaN;
    };

    expect(settleFor("work", 0.5)).toBeGreaterThan(0.99);
    expect(settleFor("making-of", 0.5)).toBeGreaterThan(0.99);
    expect(settleFor("about", 0.5)).toBeLessThan(0.01);
    expect(settleFor("contact", 0.9)).toBeGreaterThan(0.99);
  });
});

describe("the hero's glide", () => {
  // At 1000 by 500 the fake view is a half frame of 2 by 1: the box's centre
  // is at 1, -0.5 in world units, and the middle at 0, 0.
  const hero = { x: 0.5, y: -0.5, halfWidth: 0.25, halfHeight: 0.5 };
  const at = (progress: number) => {
    const travel = dotTravel(progress);
    return { x: 1 - travel, y: -0.5 * (1 - travel), swell: dotSwell(travel) };
  };

  async function heroAtTop() {
    const { options } = mount("webgpu", 1000, 500);
    const runtime = await createRuntime(options);
    runtime.setStage({ hero });
    runtime.setStory("hero", 0);
    runtime.run();
    for (let frame = 0; frame < 60; frame += 1) state.loop?.(16 * frame);
    return runtime;
  }

  test("REQ-SCR-01 REQ-SCR-07 as the page scrolls the dot glides to the middle and swells, on the scroll's own frame", async () => {
    const runtime = await heroAtTop();
    expect(story.dotCentre.value.x).toBeCloseTo(1, 6);
    expect(story.dotSwell.value).toBe(1);

    for (let frame = 1; frame <= 50; frame += 1) {
      const progress = 0.02 * frame;
      runtime.setStory("hero", progress);
      state.loop?.(960 + 16 * frame);
      const expected = at(progress);
      expect(story.dotCentre.value.x).toBeCloseTo(expected.x, 6);
      expect(story.dotCentre.value.y).toBeCloseTo(expected.y, 6);
      expect(story.dotSwell.value).toBeCloseTo(expected.swell, 6);
      expect(state.halftones[0]?.hero?.swell).toBeCloseTo(expected.swell, 6);
    }
    // At the middle as the hero ends, at its full swell, and the bloom
    // grows from there.
    runtime.setStory("bloom", 0);
    state.loop?.(2000);
    expect(story.dotCentre.value.x).toBeCloseTo(0, 6);
    expect(story.dotCentre.value.y).toBeCloseTo(0, 6);
    expect(story.dotSwell.value).toBe(DOT_SWELL);
    expect(story.dotSeed.value.x).toBeCloseTo(0, 6);
    expect(story.dotSeed.value.y).toBeCloseTo(0, 6);
    expect(state.halftones[0]?.hero).toMatchObject({ x: 500, y: 250 });

    // Scrolling back runs it backwards.
    runtime.setStory("hero", 0.98);
    state.loop?.(2016);
    expect(story.dotCentre.value.x).toBeCloseTo(at(0.98).x, 6);
  });

  test("REQ-SCR-05 a jump from the top to the field chapter glides the dot there, its swell with it", async () => {
    const runtime = await heroAtTop();
    runtime.setStory("bloom", 0.05);
    state.loop?.(1000);
    const x = story.dotCentre.value.x;
    const swell = story.dotSwell.value;
    expect(x).toBeLessThan(1);
    expect(x).toBeGreaterThan(0);
    // The swell keeps to the dot's place on its way.
    expect(swell - 1).toBeCloseTo((DOT_SWELL - 1) * (1 - x), 6);
    for (let frame = 1; frame < 300; frame += 1)
      state.loop?.(1000 + 16 * frame);
    expect(story.dotCentre.value.x).toBeCloseTo(0, 3);
    expect(story.dotSwell.value).toBeCloseTo(DOT_SWELL, 3);
  });

  test("REQ-A11Y-03 a calm field keeps the dot in its box at its own size, wherever the hero is scrolled", async () => {
    const { options } = mount("webgpu", 1000, 500);
    const runtime = await createRuntime(options);
    runtime.setStage({ hero });
    runtime.setStory("hero", 0.8);
    await runtime.drawStill();
    expect(state.halftones[0]?.hero).toMatchObject({
      x: 750,
      y: 375,
      swell: 1,
    });
    expect(story.dotSwell.value).toBe(1);
  });
});

describe("the stage follow", () => {
  const work = { x: 0.5, y: 0, halfWidth: 0.5, halfHeight: 0.5 };

  async function formedOnStage() {
    const { options } = mount("webgpu", 1000, 500);
    const runtime = await createRuntime(options);
    runtime.setStage({ work });
    runtime.setStory("work", 0.5);
    runtime.run();
    for (let frame = 0; frame < 300; frame += 1) state.loop?.(16 * frame);
    return runtime;
  }

  test("REQ-SCR-05 a work stage that moves a little between frames is taken at once, and the formed particles are drawn ahead by their lag until they catch up", async () => {
    const runtime = await formedOnStage();
    expect(story.shapeCentre.value.y).toBeCloseTo(0, 6);
    expect(state.drawOffset[1]).toBeCloseTo(0, 6);

    // A tenth of the screen's half height: taken at once, no glide.
    runtime.setStage({ work: { ...work, y: 0.1 } });
    state.loop?.(4816);
    expect(story.shapeCentre.value.y).toBeCloseTo(0.1, 6);
    // The particles have barely moved yet, so they are drawn nearly the
    // whole move ahead: the formation is on its frame.
    expect(state.drawOffset[1]).toBeGreaterThan(0.09);
    expect(state.drawOffset[1]).toBeLessThanOrEqual(0.1);

    for (let frame = 0; frame < 300; frame += 1) {
      state.loop?.(4832 + 16 * frame);
    }
    expect(story.shapeCentre.value.y).toBeCloseTo(0.1, 6);
    expect(Math.abs(state.drawOffset[1])).toBeLessThan(1e-3);
  });

  test("REQ-SCR-05 while a row scrolls in small steps the shape's centre is on its frame every frame, and the lag drawn ahead grows and then settles", async () => {
    const runtime = await formedOnStage();
    const offsets: number[] = [];
    for (let frame = 1; frame <= 30; frame += 1) {
      const y = 0.02 * frame;
      runtime.setStage({ work: { ...work, y } });
      state.loop?.(4800 + 16 * frame);
      expect(story.shapeCentre.value.y).toBeCloseTo(y, 6);
      offsets.push(state.drawOffset[1]);
    }
    // The particles trail a moving frame, and the draw makes up for it.
    expect(offsets.at(-1) ?? 0).toBeGreaterThan(offsets[0] ?? 0);
    expect(offsets.every((offset) => offset > 0)).toBe(true);

    for (let frame = 0; frame < 300; frame += 1) {
      state.loop?.(6000 + 16 * frame);
    }
    expect(Math.abs(state.drawOffset[1])).toBeLessThan(1e-3);
  });

  test("REQ-SCR-05 a jump between frames, a new row, still glides there", async () => {
    const runtime = await formedOnStage();
    runtime.setStage({ work: { ...work, y: 0.9 } });
    state.loop?.(4816);
    const moved = story.shapeCentre.value.y;
    expect(moved).toBeGreaterThan(0);
    expect(moved).toBeLessThan(0.5);
  });

  test("REQ-SCR-08 D-146 D-147 the contact sky is placed each step for the page's view, on the sky band", async () => {
    const { options } = mount("webgpu", 1000, 500);
    const runtime = await createRuntime(options);
    const view = {
      at: Date.parse("2026-01-15T16:00:00Z"),
      turn: 2,
      tilt: -1,
      horizon: null,
      reveal: [0, 1],
      trace: { constellation: 59, done: 2, partial: 0.5, flash: 0 },
    };
    runtime.setSky(view);
    runtime.setStory("contact", 0.5);
    state.skyUpdates.length = 0;
    runtime.run();
    state.loop?.(16);
    state.loop?.(32);

    expect(story.skyWeight.value).toBe(1);
    const last = state.skyUpdates.at(-1);
    expect(last?.view).toEqual(view);
    expect(last?.frame.width).toBe(1000);
    expect(last?.frame.height).toBe(500);
    // The band: 0.6 of 500 px, under 80 degrees at 1000 / 220 px a degree.
    expect(last?.frame.horizon).toBeCloseTo(300);
    // The screen's top left is the frame's top left at the focus plane.
    expect(last?.origin.x).toBeCloseTo(-2);
    expect(last?.origin.y).toBeCloseTo(1);
    // A copy, not the page's own object.
    expect(last?.view).not.toBe(view);
  });

  test("REQ-SCR-08 D-146 a sky catalogue that fails to load gives an empty sky, never a lost field", async () => {
    await expect(
      loadSkyCatalogue(() => Promise.reject(new Error("chunk failed"))),
    ).resolves.toEqual({ stars: [], segments: [], constellations: [] });
    const real = await loadSkyCatalogue();
    expect(real.constellations).toHaveLength(88);
    expect(real.stars.length).toBeGreaterThan(0);
  });

  test("REQ-SCR-08 REQ-A11Y-03 calm turned on in contact is drawn again once on the calm view the page sends next, and the same view again draws nothing", async () => {
    const { options } = mount("webgpu", 1000, 500);
    const runtime = await createRuntime(options);
    const at = Date.parse("2026-01-15T16:00:00Z");
    const live = {
      at,
      turn: 2,
      tilt: -1,
      horizon: null,
      reveal: [0, 1],
      trace: { constellation: 59, done: 2, partial: 0.5, flash: 0 },
    };
    const calm = { ...live, turn: 0, tilt: 0, trace: null };
    runtime.setSky(live);
    runtime.setStory("contact", 0.5);
    runtime.run();
    state.loop?.(16);
    runtime.pause();
    await runtime.drawStill();
    await settled();
    const renders = count("render");

    runtime.setSky(calm);
    await settled();
    expect(count("render")).toBe(renders + 1);
    expect(state.skyUpdates.at(-1)?.view).toEqual(calm);

    runtime.setSky({ ...calm, reveal: [...calm.reveal] });
    await settled();
    expect(count("render")).toBe(renders + 1);
  });

  test("REQ-SCR-07 the runtime sets the field chapter's ellipse, and the open lines' clearance, for the wordmark from the start and again on every resize", async () => {
    // The fake atlas's square stands in for the wordmark's extent.
    const square = { halfWidth: 1, halfHeight: 1, area: 2 };
    const { options, resizeTo } = mount("webgpu", 1000, 500);
    await createRuntime(options);
    const wide = orbitAxes(viewFor(2), square);
    expect(state.orbit.value.x).toBeCloseTo(wide.a, 9);
    expect(state.orbit.value.y).toBeCloseTo(wide.b, 9);
    expect(state.lineClear.value).toBeCloseTo(
      openLineClear(viewFor(2), square),
      9,
    );

    resizeTo(500, 1000);
    const tall = orbitAxes(viewFor(0.5), square);
    expect(state.orbit.value.x).toBeCloseTo(tall.a, 9);
    expect(state.orbit.value.y).toBeCloseTo(tall.b, 9);
    expect(state.lineClear.value).toBeCloseTo(
      openLineClear(viewFor(0.5), square),
      9,
    );
  });

  test("REQ-SCR-08 D-146 a horizon the page sends wins over the band's", async () => {
    const { options } = mount("webgpu", 1000, 500);
    const runtime = await createRuntime(options);
    runtime.setSky({
      at: Date.parse("2026-01-15T16:00:00Z"),
      turn: 0,
      tilt: 0,
      horizon: 321,
      reveal: [],
      trace: null,
    });
    runtime.setStory("contact", 0.5);
    runtime.run();
    state.loop?.(16);
    state.loop?.(32);
    expect(state.skyUpdates.at(-1)?.frame.horizon).toBe(321);
  });

  test("REQ-SCR-08 D-146 no sky is placed outside the contact chapter, and with no view from the page the sky is the moment, unturned", async () => {
    const { options } = mount("webgpu", 1000, 500);
    const runtime = await createRuntime(options);
    runtime.setStory("about", 0.5);
    state.skyUpdates.length = 0;
    runtime.run();
    state.loop?.(16);
    state.loop?.(32);
    expect(state.skyUpdates).toHaveLength(0);

    runtime.setStory("contact", 0.5);
    state.loop?.(48);
    const last = state.skyUpdates.at(-1);
    expect(last?.view).toMatchObject({
      turn: 0,
      tilt: 0,
      reveal: [],
      trace: null,
    });
    expect(last?.frame.horizon).toBeCloseTo(300);
  });
});

describe("the swirl at the pointer, field chapter only", () => {
  test("REQ-SCR-06 outside the field chapter the pointer still pushes the field, with no swirl", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.setStory("work", 0.5);
    runtime.run();
    runtime.setPointer(0.2, 0.2, true);
    for (let frame = 0; frame < 120; frame += 1) state.loop?.(16 * frame);

    expect(state.swirl).toBe(0);
    expect(state.pushes.at(-1)).toBe(PUSH);

    // Into the field chapter: the swirl winds up there.
    runtime.setStory("bloom", 0.8);
    for (let frame = 120; frame < 240; frame += 1) state.loop?.(16 * frame);
    expect(state.swirl).toBeGreaterThan(0.9);

    // And lets go on the way out.
    runtime.setStory("making-of", 0.5);
    for (let frame = 240; frame < 360; frame += 1) state.loop?.(16 * frame);
    expect(state.swirl).toBeLessThan(0.05);
    expect(state.pushes.at(-1)).toBe(PUSH);
  });
});

describe("the swirl at the pointer", () => {
  test("REQ-SCR-06 REQ-A11Y-03 the swirl winds up while the pointer stirs a running field, lets go when it stops, and a still has none", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.setStory("bloom", 1);
    runtime.run();
    state.loop?.(0);
    expect(state.swirl).toBe(0);

    runtime.setPointer(0.2, 0.2, true);
    for (let frame = 1; frame < 120; frame += 1) state.loop?.(16 * frame);
    expect(state.swirl).toBeGreaterThan(0.9);

    runtime.setPointer(0.2, 0.2, false);
    for (let frame = 120; frame < 240; frame += 1) state.loop?.(16 * frame);
    expect(state.swirl).toBeLessThan(0.05);

    runtime.setPointer(0.2, 0.2, true);
    for (let frame = 240; frame < 300; frame += 1) state.loop?.(16 * frame);
    runtime.pause();
    await runtime.drawStill();
    expect(state.swirl).toBe(0);
  });
});

describe("the making-of passes", () => {
  test("REQ-ENG-09 on WebGPU every pass is live: the field builds the velocity draw, and each frame draws the cards after the halftone's frame, in one call", async () => {
    const { options } = mount("webgpu");
    const runtime = await createRuntime(options);

    expect(state.velocityAsked).toEqual([true]);
    expect(state.passesBuilt).toEqual([true]);

    runtime.setPasses(ALL_CARDS);
    runtime.run();
    state.log.length = 0;
    state.loop?.(16);

    expect(state.log).toEqual(["halftone render", "render", "passes render"]);
    expect(drawnPasses()).toEqual([[...PASSES]]);
  });

  test("REQ-ENG-09 REQ-ENG-05 on WebGL2 the field has no velocity draw, and a velocity card is never drawn", async () => {
    state.isWebGL = true;
    const { options } = mount("webgl2");
    const runtime = await createRuntime(options);

    expect(state.velocityAsked).toEqual([false]);
    expect(state.passesBuilt).toEqual([false]);

    runtime.setPasses(ALL_CARDS);
    await runtime.drawStill();

    expect(drawnPasses()).toEqual([["points", "density", "glow", "final"]]);
  });

  test("REQ-ENG-09 REQ-ENG-05 a renderer asked for WebGPU that came back on WebGL2 draws as tier 2, without velocity", async () => {
    state.isWebGL = true;
    const { options } = mount("webgpu");
    const runtime = await createRuntime(options);

    runtime.setPasses(ALL_CARDS);
    await runtime.drawStill();

    expect(state.velocityAsked).toEqual([false]);
    expect(drawnPasses()).toEqual([["points", "density", "glow", "final"]]);
  });

  test("REQ-ENG-09 each card shows its pass of the part of the frame right behind its face, one to one", async () => {
    const { options } = mount("webgpu", 1000, 500);
    const runtime = await createRuntime(options);

    runtime.setPasses([flatCard("density", 0)]);
    await runtime.drawStill();

    // 150 by 200 CSS px in the middle of a 1000 by 500 frame: its own
    // rectangle, drawn at the frame's own size.
    expect(state.passRenders).toEqual([
      [
        {
          pass: "density",
          crop: {
            x: expect.closeTo(425, 9),
            y: expect.closeTo(150, 9),
            width: expect.closeTo(150, 9),
            height: expect.closeTo(200, 9),
          },
          sharpness: expect.closeTo(1, 9),
        },
      ],
    ]);
  });

  test("REQ-ENG-09 null or an empty list means no pass work at all in the frame", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.run();

    runtime.setPasses(ALL_CARDS);
    state.loop?.(16);
    runtime.setPasses(null);
    state.loop?.(32);
    runtime.setPasses([]);
    state.loop?.(48);

    expect(count("passes render")).toBe(1);
    expect(count("halftone render")).toBe(3);
  });

  test("REQ-ENG-09 a card whose corners make no face, or that repeats a pass already drawn, is not drawn", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    const point = { x: 0.2, y: 0.2 };
    const crossed: PassCard = {
      pass: "glow",
      corners: [
        { x: -0.2, y: 0.4 },
        { x: 0.2, y: -0.4 },
        { x: 0.2, y: 0.4 },
        { x: -0.2, y: -0.4 },
      ],
    };

    runtime.setPasses([
      { pass: "points", corners: [point, point, point, point] },
      {
        pass: "density",
        corners: [{ x: Number.NaN, y: 0 }, point, point, point],
      },
      crossed,
      flatCard("final", -0.5),
      flatCard("final", 0.5),
    ]);
    await runtime.drawStill();

    expect(drawnPasses()).toEqual([["final"]]);
  });

  test("REQ-ENG-09 the runtime keeps its own copy of the cards: the page may reuse its objects", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    const cards = [flatCard("density", 0)];
    runtime.setPasses(cards);
    runtime.run();

    const first = cards[0];
    if (first === undefined) throw new Error("no card");
    first.pass = "points";
    first.corners[0].x = -1;
    state.loop?.(16);

    expect(state.passRenders).toEqual([
      [
        expect.objectContaining({
          pass: "density",
          crop: expect.objectContaining({ x: expect.closeTo(425, 9) }),
        }),
      ],
    ]);
  });

  test("REQ-ENG-09 REQ-A11Y-03 a still is drawn with its cards; cards that move draw it again once, as it is, and the same cards again draw nothing", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.setStory("making-of", 0.5);
    runtime.setPasses(ALL_CARDS);
    await runtime.drawStill();
    expect(count("passes render")).toBe(1);
    const steps = state.computes.length;

    // Two scroll frames in one task: one draw.
    runtime.setPasses([flatCard("points", 0.1)]);
    runtime.setPasses([flatCard("points", 0.2)]);
    await settled();
    expect(count("halftone render")).toBe(2);
    expect(drawnPasses().at(-1)).toEqual(["points"]);
    expect(state.computes).toHaveLength(steps);

    runtime.setPasses([flatCard("points", 0.2)]);
    await settled();
    expect(count("halftone render")).toBe(2);

    // Gone from the screen: drawn once more, without them.
    runtime.setPasses(null);
    await settled();
    expect(count("halftone render")).toBe(3);
    expect(count("passes render")).toBe(2);
    expect(state.loop).toBeNull();
  });

  test("REQ-ENG-09 REQ-A11Y-03 cards sent with a new chapter to a still settle and draw it once", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.setStory("work", 0.5);
    await runtime.drawStill();
    state.computes.length = 0;

    runtime.setStory("making-of", 0.5);
    runtime.setPasses(ALL_CARDS);
    await settled();

    expect(state.computes).toEqual(settle());
    expect(count("halftone render")).toBe(2);
    expect(count("passes render")).toBe(1);
  });

  test("REQ-ENG-07 a paused field that is not calm draws nothing for new cards", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.run();
    state.loop?.(16);
    runtime.pause();
    state.log.length = 0;

    runtime.setPasses(ALL_CARDS);
    await settled();

    expect(state.log).toEqual([]);
  });

  test("REQ-ENG-07 a calm field whose canvas is hidden draws its cards when it is shown again", async () => {
    const { options, resizeTo } = mount("webgpu", 1000, 500);
    const runtime = await createRuntime(options);
    await runtime.drawStill();
    resizeTo(0, 0);
    state.log.length = 0;

    runtime.setPasses(ALL_CARDS);
    await settled();
    expect(state.log).toEqual([]);

    resizeTo(1000, 500);
    expect(count("passes render")).toBe(1);
  });

  test("REQ-ENG-08 the soft look has no passes to draw: no viewer is built and no card is drawn", async () => {
    state.halftoneWorks = false;
    const { options } = mount();
    const runtime = await createRuntime(options);

    runtime.setPasses(ALL_CARDS);
    await runtime.drawStill();

    expect(runtime.look).toBe("soft");
    expect(state.passesBuilt).toEqual([]);
    expect(state.log).not.toContain("passes render");
  });
});

describe("the flow clock", () => {
  test("REQ-SCR-07 the flow clock steps with each step's own length and the release that step simulates, and starts again with every seat", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.setStory("hero", 0);
    runtime.run();
    state.loop?.(16);

    expect(state.resetFlows).toBe(1);
    // The seat's step of no length, then the frame's own step.
    expect(state.flows).toEqual([
      [0, 0],
      [1 / 60, 0],
    ]);

    runtime.setStory("bloom", 1);
    state.loop?.(32);
    const [seconds, release] = state.flows.at(-1) ?? [0, 0];
    expect(seconds).toBe(1 / 60);
    // The followed release, gliding up from the hero's 0.
    expect(release).toBeGreaterThan(0);
    expect(release).toBeLessThan(1);
    expect(release).toBe(story.release.value);
  });
});

describe("the easter eggs", () => {
  /** Runs frames of the fake timer's step until the field's time reaches seconds. */
  function runFor(seconds: number, from = { time: 0 }) {
    const frames = Math.ceil(seconds / state.delta);
    for (let index = 0; index < frames; index += 1) {
      from.time += 16;
      state.loop?.(from.time);
    }
    return from;
  }

  test("REQ-NAV-05 gg steps through its own moments on the GG band, fitted as the bloom's mark is, and ends on the rest values", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.setStory("about", 0.5);
    runtime.run();
    state.loop?.(16);
    state.eggs.length = 0;

    runtime.playEgg("gg");
    const clock = runFor(1.5);
    const during = state.eggs.at(-1);
    // The fake atlas puts gg in the sixth band, and every shape in a square
    // box; the fit is the one eggPlacement gives on this 2 by 1 frame.
    expect(during?.shape).toBe(5);
    const placed = eggPlacement(
      { halfWidth: 1, halfHeight: 1, area: 2 },
      { halfWidth: 2, halfHeight: 1 },
    );
    expect(during?.scale).toBeCloseTo(placed.scale, 6);
    expect(during?.frame).toEqual(eggFrame("gg", state.eggs.length / 60));
    // The formation holds the whole field, so the light is its own.
    expect(state.light.value).toBeCloseTo(eggLight(placed.area, "halftone"), 6);
    expect(state.halftones.at(-1)?.formed).toBeCloseTo(1, 6);

    runFor(EGG_SECONDS.gg - 1.5 + 0.1, clock);
    expect(state.eggs.at(-1)?.frame).toEqual(eggFrame("gg", -1));
    expect(state.eggs.at(-1)?.frame.form).toBe(0);
  });

  test("REQ-NAV-05 gg is sent in pieces whose fall keeps the letters' light and white; the flip sends none and leaves the story's light and white as they are", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.setStory("about", 0.5);
    runtime.run();
    const clock = runFor(1);
    const storyLight = state.light.value;
    const storyFormed = state.halftones.at(-1)?.formed ?? -1;

    runtime.playEgg("gg");
    runFor((GG_CRUMBLE.from + GG_CRUMBLE.to) / 2, clock);
    expect(state.eggs.at(-1)?.chunk).toBe(EGG_CHUNK.gg);
    const placed = eggPlacement(
      { halfWidth: 1, halfHeight: 1, area: 2 },
      { halfWidth: 2, halfHeight: 1 },
    );
    // Mid crumble the field keeps the whole letters' light and white.
    expect(state.light.value).toBeCloseTo(eggLight(placed.area, "halftone"), 6);
    expect(state.halftones.at(-1)?.formed).toBeCloseTo(1, 6);

    runFor(EGG_SECONDS.gg, clock);
    runtime.playEgg("flip");
    runFor(1.6, clock);
    expect(state.eggs.at(-1)?.chunk).toBe(0);
    expect(state.eggs.at(-1)?.frame.rain).toBeGreaterThan(1.5);
    // The rain carries a light of its own (field.ts), so the story's holds.
    expect(state.light.value).toBeCloseTo(storyLight, 6);
    expect(state.halftones.at(-1)?.formed).toBeCloseTo(storyFormed, 6);
  });

  test("REQ-NAV-05 the flow clock holds while an egg plays and runs again after it", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.setStory("about", 0.5);
    runtime.run();
    state.loop?.(16);

    runtime.playEgg("flip");
    const clock = runFor(1);
    expect(state.flows.at(-1)?.[0]).toBe(0);
    runFor(EGG_SECONDS.flip, clock);
    expect(state.flows.at(-1)?.[0]).toBe(1 / 60);
  });

  test("REQ-NAV-05 a second egg while one plays, an egg sent to a paused field and an unknown name are ignored", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.setStory("work", 0.2);

    runtime.playEgg("gg");
    runtime.run();
    state.loop?.(16);
    expect(state.eggs).toHaveLength(0);

    runtime.playEgg("mark");
    runtime.playEgg("gg");
    const clock = runFor(1);
    expect(state.eggs.at(-1)?.frame).toEqual(
      expect.objectContaining({ gravity: 0, form: 1 }),
    );
    // The mark's band, not gg's: the second call changed nothing.
    expect(state.eggs.at(-1)?.shape).toBe(0);

    runFor(EGG_SECONDS.mark, clock);
    state.eggs.length = 0;
    runtime.playEgg("bounce" as never);
    runFor(0.5, clock);
    expect(state.eggs).toHaveLength(0);
  });

  test("REQ-NAV-05 REQ-A11Y-03 calm ends an egg at once and its still is seated and settled, and a still ignores a new egg", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.setStory("about", 0.5);
    runtime.run();
    const clock = runFor(0.5);
    runtime.playEgg("gg");
    runFor(1, clock);

    runtime.pause();
    state.computes.length = 0;
    await runtime.drawStill();

    expect(state.eggs.at(-1)?.frame).toEqual(eggFrame("gg", -1));
    // One reseat step, then the settle.
    expect(state.computes).toEqual(settle([1]));

    state.eggs.length = 0;
    runtime.playEgg("flip");
    runtime.setStory("about", 0.6);
    await settled();
    expect(state.eggs).toHaveLength(0);
    // Nor once the field runs again.
    runtime.run();
    runFor(0.5, clock);
    expect(state.eggs).toHaveLength(0);
  });

  test("REQ-NAV-05 the formation's share of the light leans in as it gathers and out again once it has let go", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.setStory("hero", 0);
    runtime.run();
    state.loop?.(16);
    const before = state.light.value;

    runtime.playEgg("mark");
    const clock = runFor(0.3);
    const held = heldShare(eggFrame("mark", state.eggs.length / 60));
    expect(held).toBeGreaterThan(0);
    expect(held).toBeLessThan(1);
    const placed = eggPlacement(
      { halfWidth: 1, halfHeight: 1, area: 2 },
      { halfWidth: 2, halfHeight: 1 },
    );
    const own = eggLight(placed.area, "halftone");
    const lit = litShare(eggFrame("mark", state.eggs.length / 60));
    expect(state.light.value).toBeCloseTo(before + (own - before) * lit, 6);
    expect(Math.abs(state.light.value - before)).toBeGreaterThan(0.001);

    runFor(EGG_SECONDS.mark, clock);
    expect(state.light.value).toBeCloseTo(before, 6);
  });
});

describe("the ripple", () => {
  /** Runs frames of the fake timer's step until the field's time reaches seconds. */
  function runFor(seconds: number, from = { time: 0 }) {
    const frames = Math.ceil(seconds / state.delta);
    for (let index = 0; index < frames; index += 1) {
      from.time += 16;
      state.loop?.(from.time);
    }
    return from;
  }

  test("REQ-FORM-05 one ripple runs its clock from the start to its length, ends on 0 and leaves the story, the light and every particle's seat as they were", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.setStory("contact", 0.5);
    runtime.run();
    const clock = runFor(1);
    expect(story.rippleSeconds.value).toBe(0);
    const light = state.light.value;
    const applied = state.applied.length;
    state.computes.length = 0;
    state.eggs.length = 0;

    runtime.ripple();
    runFor(0.5, clock);
    expect(story.rippleSeconds.value).toBeCloseTo(0.5, 6);
    runFor(1, clock);
    expect(story.rippleSeconds.value).toBeCloseTo(1.5, 6);
    expect(story.rippleSeconds.value).toBeLessThan(RIPPLE_SECONDS);

    runFor(RIPPLE_SECONDS - 1.5 + 0.1, clock);
    expect(story.rippleSeconds.value).toBe(0);
    // Only where each particle is drawn changed: no reseat, no new targets,
    // no egg, and the light is the story's own.
    expect(state.computes.every((reseat) => reseat === 0)).toBe(true);
    expect(state.applied).toHaveLength(applied);
    expect(state.eggs).toHaveLength(0);
    expect(state.light.value).toBeCloseTo(light, 6);
  });

  test("REQ-FORM-05 a second ripple while one plays is ignored, so the ring never snaps back to the middle; one sent after it ends plays", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.setStory("contact", 0.5);
    runtime.run();
    const clock = runFor(0.2);

    runtime.ripple();
    runFor(1, clock);
    runtime.ripple();
    runFor(0.1, clock);
    expect(story.rippleSeconds.value).toBeCloseTo(1.1, 6);

    runFor(RIPPLE_SECONDS, clock);
    expect(story.rippleSeconds.value).toBe(0);
    runtime.ripple();
    runFor(0.25, clock);
    expect(story.rippleSeconds.value).toBeCloseTo(0.25, 6);
  });

  test("REQ-FORM-05 a ripple plays over an easter egg and the flow clock keeps running under it", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.setStory("about", 0.5);
    runtime.run();
    const clock = runFor(1);

    runtime.ripple();
    runFor(0.5, clock);
    expect(state.flows.at(-1)?.[0]).toBe(1 / 60);

    runtime.playEgg("flip");
    runFor(0.5, clock);
    expect(story.rippleSeconds.value).toBeCloseTo(1, 6);
    expect(state.eggs.at(-1)?.frame.rain).toBeGreaterThan(0);
  });

  test("REQ-FORM-05 REQ-A11Y-03 a paused field and a still ignore a ripple, and calm ends one at once with no new seat", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.setStory("contact", 0.5);

    // Never run: nothing is on screen to ripple.
    runtime.ripple();
    runtime.run();
    const clock = runFor(0.5);
    expect(story.rippleSeconds.value).toBe(0);

    runtime.ripple();
    runFor(0.5, clock);
    expect(story.rippleSeconds.value).toBeGreaterThan(0);

    runtime.pause();
    state.computes.length = 0;
    await runtime.drawStill();
    expect(story.rippleSeconds.value).toBe(0);
    expect(state.computes).not.toContain(1);

    runtime.ripple();
    runtime.setStory("contact", 0.6);
    await settled();
    expect(story.rippleSeconds.value).toBe(0);

    // Back from calm, the ripple that calm ended does not come back.
    runtime.run();
    runFor(0.5, clock);
    expect(story.rippleSeconds.value).toBe(0);
  });

  test("REQ-FORM-05 REQ-ENG-07 a disposed runtime ignores a ripple", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.run();
    const loop = state.loop;
    loop?.(16);
    await runtime.dispose();
    expect(() => runtime.ripple()).not.toThrow();
    // A frame the browser had already queued draws no ring.
    loop?.(32);
    expect(story.rippleSeconds.value).toBe(0);
  });
});

describe("the sound", () => {
  function runFrames(frames: number, from = { time: 0 }) {
    for (let index = 0; index < frames; index += 1) {
      from.time += 16;
      state.loop?.(from.time);
    }
    return from;
  }

  test("REQ-SND-03 with no sound each strand's phase is the elapsed time times STRANDS_SPEED and its amplitude the one drawn", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.setStory("about", 0.5);
    runtime.run();
    runFrames(30);

    const last = state.strands.at(-1);
    expect(last?.lifts).toEqual([1, 1, 1]);
    // The seat's step of no length, then thirty frames of a sixtieth.
    for (const phase of last?.phases ?? []) {
      expect(phase).toBeCloseTo(30 * (1 / 60) * STRANDS_SPEED, 9);
    }
  });

  test("REQ-SND-03 the strands follow the levels eased, one band each, and ease back to the drawn strands when sound goes off", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.setStory("about", 0.5);
    runtime.run();
    const clock = runFrames(2);

    runtime.setAudio([1, 0.5, Number.NaN]);
    runFrames(1, clock);
    const first = state.strands.at(-1)?.lifts ?? [];
    // One step of a sixtieth against a 60 ms attack: part of the way there.
    expect(first[0]).toBeGreaterThan(1);
    expect(first[0]).toBeLessThan(1 + AUDIO_LIFT);
    expect(first[2]).toBe(1);

    runFrames(60, clock);
    const risen = state.strands.at(-1)?.lifts ?? [];
    expect(risen[0]).toBeCloseTo(1 + AUDIO_LIFT, 3);
    expect(risen[1]).toBeCloseTo(1 + AUDIO_LIFT / 2, 3);
    expect(risen[2]).toBe(1);

    runtime.setAudio(null);
    runFrames(1, clock);
    const falling = state.strands.at(-1)?.lifts ?? [];
    // The release is slower than the attack.
    expect(falling[0]).toBeGreaterThan(1 + AUDIO_LIFT * 0.9);
    runFrames(180, clock);
    expect(state.strands.at(-1)?.lifts[0]).toBeCloseTo(1, 3);
  });

  test("REQ-SND-03 REQ-A11Y-03 a still ignores the levels: its strands are as drawn", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.setStory("about", 0.5);
    runtime.setAudio([1, 1, 1]);
    runtime.run();
    runFrames(30);
    expect(state.strands.at(-1)?.lifts[0]).toBeGreaterThan(1);

    runtime.pause();
    state.strands.length = 0;
    await runtime.drawStill();
    expect(state.strands.length).toBeGreaterThan(0);
    for (const { lifts } of state.strands) expect(lifts).toEqual([1, 1, 1]);
  });
});

describe("the carry", () => {
  /** Runs frames of the fake timer's step until the field's time reaches seconds. */
  function runFor(seconds: number, from = { time: 0 }) {
    const frames = Math.ceil(seconds / state.delta - 1e-9);
    for (let index = 0; index < frames; index += 1) {
      from.time += 16;
      state.loop?.(from.time);
    }
    return from;
  }

  const heroLight = () => state.halftones[0]?.hero?.light;

  const reform = (picture: boolean) =>
    ({
      type: "reform",
      title: {
        lines: [
          {
            text: "Coup Online",
            stage: { x: 0, y: 0.5, halfWidth: 0.4, halfHeight: 0.1 },
          },
        ],
        font: "700 48px sans-serif",
      },
      picture: picture
        ? { x: 0, y: -0.5, halfWidth: 0.5, halfHeight: 0.2 }
        : null,
    }) as const;

  test("REQ-MOT-03 a scatter runs to its length, then holds the field dark until the next move; only its first step gives the start speed, and the hero's dot gives its light up from the dot", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.setStage({ hero: { x: 0.5, y: 0.5, halfWidth: 0, halfHeight: 0 } });
    runtime.setStory("hero", 0);
    runtime.run();
    const clock = runFor(0.5);
    expect(heroLight()).toBe(1);
    state.carrySteps.length = 0;

    runtime.carry({ type: "scatter" });
    runFor(DOT_GONE * carryLength("scatter") + 0.05, clock);
    expect(state.carrySteps[0]).toEqual({
      kind: CARRY_KIND.scatter,
      first: 1,
      seat: 0,
    });
    expect(state.carrySteps.slice(1).every((at) => at.first === 0)).toBe(true);
    expect(state.carrySteps.every((at) => at.seat === 0)).toBe(true);
    expect(heroLight()).toBe(0);
    // The dot shows, so the field flies out from it: half the frame's half
    // width and height from its middle on the 1000 by 500 canvas.
    expect(fakes.carry.centre.value.x).toBeCloseTo(1, 6);
    expect(fakes.carry.centre.value.y).toBeCloseTo(0.5, 6);
    expect(fakes.carry.far.value).toBeGreaterThan(0);

    runFor(carryLength("scatter"), clock);
    expect(fakes.carry.kind.value).toBe(CARRY_KIND.held);
    expect(fakes.carry.light.value).toBe(0);
    runFor(2, clock);
    expect(fakes.carry.kind.value).toBe(CARRY_KIND.held);
    expect(heroLight()).toBe(0);
    // Held, not seated: the story never takes the field back by itself.
    expect(state.computes.slice(-120).every((reseat) => reseat === 0)).toBe(
      true,
    );
  });

  test("REQ-MOT-02 REQ-MOT-03 a window resized in the middle of a carry sizes it afresh and lets it run on, and a gather still ends by itself", async () => {
    const { options, resizeTo } = mount("webgpu", 1000, 500);
    const runtime = await createRuntime(options);
    runtime.setStory("hero", 0);
    runtime.run();
    const clock = runFor(0.5);
    runtime.carry({ type: "scatter" });
    runFor(0.3, clock);
    const far = fakes.carry.far.value;
    const light = fakes.carry.light.value;
    const at = state.carrySteps.length;
    // Half as wide: the frame's longer side is now its height.
    resizeTo(500, 500);
    expect(fakes.carry.far.value).toBeCloseTo(far / 2, 6);
    expect(fakes.carry.kind.value).toBe(CARRY_KIND.scatter);
    // Not begun again: no first step, no seat, the light no brighter.
    runFor(0.1, clock);
    expect(
      state.carrySteps.slice(at).every((step) => !step.first && !step.seat),
    ).toBe(true);
    expect(fakes.carry.light.value).toBeLessThanOrEqual(light);
    runFor(carryLength("scatter"), clock);
    expect(fakes.carry.kind.value).toBe(CARRY_KIND.held);

    runtime.carry({ type: "gather" });
    runFor(0.4, clock);
    resizeTo(1000, 500);
    expect(fakes.carry.kind.value).toBe(CARRY_KIND.gather);
    expect(fakes.carry.far.value).toBeCloseTo(far, 6);
    runFor(carryLength("gather"), clock);
    expect(fakes.carry.kind.value).toBe(CARRY_KIND.none);
    expect(heroLight()).toBe(1);
  });

  test("REQ-MOT-03 away from the hero the scatter flies out from the middle of the screen", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.setStory("work", 0.5);
    runtime.run();
    const clock = runFor(0.5);
    runtime.carry({ type: "scatter" });
    runFor(0.1, clock);
    expect(fakes.carry.centre.value.x).toBe(0);
    expect(fakes.carry.centre.value.y).toBe(0);
  });

  test("REQ-MOT-03 a gather with none under way starts from beyond the edges on its first step, lights the dot again over its last quarter and ends by itself, the story's field again", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.setStory("hero", 0);
    runtime.run();
    const clock = runFor(0.5);
    runtime.carry({ type: "scatter" });
    runFor(carryLength("scatter") + 0.1, clock);
    expect(fakes.carry.kind.value).toBe(CARRY_KIND.held);
    state.carrySteps.length = 0;
    state.computes.length = 0;

    runtime.carry({ type: "gather" });
    runFor(0.1, clock);
    expect(state.carrySteps[0]).toEqual({
      kind: CARRY_KIND.gather,
      first: 1,
      seat: 1,
    });
    expect(state.carrySteps.slice(1).every((at) => at.seat === 0)).toBe(true);
    // From beyond the edges, dark: each particle is lit as it starts.
    expect(fakes.carry.light.value).toBe(0);
    runFor(DOT_BACK * carryLength("gather") - 0.15, clock);
    expect(heroLight()).toBe(0);

    runFor(
      carryLength("gather") - DOT_BACK * carryLength("gather") + 0.1,
      clock,
    );
    expect(fakes.carry.kind.value).toBe(CARRY_KIND.none);
    expect(fakes.carry.light.value).toBe(1);
    expect(heroLight()).toBe(1);
    // It flew the particles home; nothing was seated.
    expect(state.computes.every((reseat) => reseat === 0)).toBe(true);
  });

  test("REQ-MOT-03 a gather sent while a scatter is under way starts from where the particles are, with the light the scatter had there", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.setStory("hero", 0);
    runtime.run();
    const clock = runFor(0.5);
    runtime.carry({ type: "scatter" });
    // Most of the way through its fade.
    runFor(0.7, clock);
    const light = fakes.carry.light.value;
    expect(light).toBeGreaterThan(0);
    expect(light).toBeLessThan(1);
    state.carrySteps.length = 0;

    runtime.carry({ type: "gather" });
    runFor(1 / 60, clock);
    expect(state.carrySteps[0]).toEqual({
      kind: CARRY_KIND.gather,
      first: 1,
      seat: 0,
    });
    expect(fakes.carry.light.value).toBeCloseTo(light, 9);
  });

  test("REQ-MOT-02 a re-form packs the title's letters and the picture's grid with the light that brings each to its tone, turns the densest cells white as it lands and holds dark at its end", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.setStory("work", 0.5);
    runtime.run();
    const clock = runFor(0.5);
    state.titlePoints = Array.from({ length: 100 }, (_, index) =>
      index % 2 === 0 ? 300 + index : 120,
    );

    runtime.carry(reform(true));
    // The picture's box is 500 by 100 CSS px on the 1000 by 500 canvas.
    const grid = (500 / PICTURE_STEP_PX) * (100 / PICTURE_STEP_PX);
    expect(state.carryTargets).toEqual([
      {
        titleCount: 50,
        pictureCount: grid,
        lights: carryLights(
          areaShare(50, TITLE_STEP_PX, 1000, 500),
          areaShare(grid, PICTURE_STEP_PX, 1000, 500),
        ),
      },
    ]);
    runFor(REFORM_LAND * carryLength("reform"), clock);
    expect(fakes.carry.kind.value).toBe(CARRY_KIND.reform);
    expect(state.halftones[0]?.formed).toBeCloseTo(1, 2);

    runFor(carryLength("reform"), clock);
    expect(fakes.carry.kind.value).toBe(CARRY_KIND.held);
    expect(fakes.carry.fade.value).toBe(0);

    // With no picture on the first screen, the picture's share drifts.
    runtime.carry(reform(false));
    expect(state.carryTargets.at(-1)?.pictureCount).toBe(0);
  });

  test.each([
    ["scatter", { type: "scatter" } as const],
    ["re-form", reform(true)],
  ])(
    "REQ-A11Y-06 REQ-MOT-02 a formed shape's white goes with a %s's burst, before the new page's words are in, and a gather brings it back",
    async (_, move) => {
      const { options } = mount();
      const runtime = await createRuntime(options);
      runtime.setStory("work", 0.5);
      runtime.run();
      const clock = runFor(3);
      const formed = () => state.halftones[0]?.formed ?? Number.NaN;
      expect(formed()).toBeCloseTo(1, 2);
      runtime.carry(move);
      runFor(FRAME_GONE * carryLength(move.type), clock);
      expect(formed()).toBeLessThan(0.01);

      runFor(carryLength(move.type), clock);
      runtime.carry({ type: "gather" });
      runFor(0.1, clock);
      expect(formed()).toBeLessThan(0.01);
      runFor(carryLength("gather"), clock);
      expect(formed()).toBeCloseTo(1, 2);
    },
  );

  test.each([
    ["scatter", { type: "scatter" } as const],
    ["re-form", reform(true)],
  ])(
    "REQ-MOT-02 REQ-MOT-03 frames slower than the field's longest step still bring a %s to its dark end on time",
    async (_, move) => {
      const { options } = mount();
      const runtime = await createRuntime(options);
      runtime.setStory("hero", 0);
      runtime.run();
      const clock = runFor(0.5);
      state.delta = 0.05;
      runtime.carry(move);
      // The first frame may have begun before the move, so it counts for one
      // step only: the page's margin of 100 ms covers what that loses.
      runFor(carryLength(move.type) + 0.05, clock);
      expect(fakes.carry.kind.value).toBe(CARRY_KIND.held);
      expect(fakes.carry.light.value).toBe(0);
      // The particles keep their own longest step.
      expect(state.stepSeconds.value).toBeLessThanOrEqual(1 / 30);
    },
  );

  test("REQ-MOT-03 a second carry before the first has stepped starts from what the first was to start from", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.setStory("hero", 0);
    runtime.run();
    const clock = runFor(0.5);
    runtime.carry(reform(false));
    runtime.carry({ type: "scatter" });
    runFor(1 / 60, clock);
    expect(fakes.carry.kind.value).toBe(CARRY_KIND.scatter);
    expect(fakes.carry.light.value).toBeGreaterThan(0.99);
    // Two gathers from beyond the edges: the second still starts there.
    runFor(carryLength("scatter"), clock);
    state.carrySteps.length = 0;
    runtime.carry({ type: "gather" });
    runtime.carry({ type: "gather" });
    runFor(1 / 60, clock);
    expect(state.carrySteps[0]?.seat).toBe(1);
  });

  test("REQ-MOT-02 a re-form sent during a scatter starts from the scatter's light", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.setStory("hero", 0);
    runtime.run();
    const clock = runFor(0.5);
    runtime.carry({ type: "scatter" });
    runFor(0.7, clock);
    const light = fakes.carry.light.value;
    runtime.carry(reform(false));
    runFor(1 / 60, clock);
    expect(fakes.carry.kind.value).toBe(CARRY_KIND.reform);
    expect(fakes.carry.light.value).toBeCloseTo(light, 9);
  });

  test("REQ-MOT-03 a carry paused half way goes on from where it was, with the time away left out", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.setStory("hero", 0);
    runtime.run();
    const clock = runFor(0.5);
    runtime.carry({ type: "scatter" });
    runFor(0.4, clock);
    const at = fakes.carry.clock.value;
    const resets = state.timerResets;
    runtime.pause();
    runtime.run();
    // three's Timer then gives the next frame its own length alone.
    expect(state.timerResets).toBe(resets + 1);
    runFor(1 / 60, clock);
    expect(fakes.carry.kind.value).toBe(CARRY_KIND.scatter);
    expect(fakes.carry.clock.value).toBeCloseTo(at + state.delta, 6);
  });

  test("REQ-MOT-03 REQ-SCR-07 the flow clock holds while a gather plays, so no line's end pulls a particle across the screen, and runs through a scatter", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.setStory("work", 0.5);
    runtime.run();
    const clock = runFor(0.5);
    runtime.carry({ type: "scatter" });
    runFor(0.1, clock);
    expect(state.flows.at(-1)?.[0]).toBeGreaterThan(0);
    runtime.carry({ type: "gather" });
    runFor(0.5, clock);
    expect(state.flows.slice(-20).every(([seconds]) => seconds === 0)).toBe(
      true,
    );
    runFor(carryLength("gather"), clock);
    expect(state.flows.at(-1)?.[0]).toBeGreaterThan(0);
  });

  test("REQ-MOT-03 REQ-A11Y-03 a still left from calm turned off elsewhere keeps a gather until the field runs, and calm and null each end a carry at once and seat the field on the story", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.setStory("hero", 0);
    await runtime.drawStill();
    runtime.carry({ type: "gather" });
    expect(fakes.carry.kind.value).toBe(CARRY_KIND.none);
    state.carrySteps.length = 0;

    runtime.run();
    const clock = runFor(0.3);
    expect(state.carrySteps[0]).toEqual({
      kind: CARRY_KIND.gather,
      first: 1,
      seat: 1,
    });
    runFor(carryLength("gather"), clock);
    runtime.carry({ type: "scatter" });
    runFor(0.2, clock);
    expect(fakes.carry.kind.value).toBe(CARRY_KIND.scatter);

    runtime.pause();
    state.computes.length = 0;
    await runtime.drawStill();
    expect(fakes.carry.kind.value).toBe(CARRY_KIND.none);
    expect(state.computes[0]).toBe(1);
    expect(heroLight()).toBe(1);

    runtime.run();
    runFor(0.3, clock);
    runtime.carry({ type: "scatter" });
    runFor(0.2, clock);
    state.computes.length = 0;
    runtime.carry(null);
    expect(fakes.carry.kind.value).toBe(CARRY_KIND.none);
    runFor(1 / 60, clock);
    expect(state.computes[0]).toBe(1);
  });

  test("REQ-MOT-03 a carry ends an egg and a ripple, and neither plays while a carry has the field", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.setStory("about", 0.5);
    runtime.run();
    const clock = runFor(0.5);
    runtime.playEgg("flip");
    runtime.ripple();
    runFor(0.3, clock);
    expect(story.rippleSeconds.value).toBeGreaterThan(0);
    expect(state.eggs.at(-1)?.frame.rain).toBeGreaterThan(0);

    runtime.carry({ type: "scatter" });
    expect(story.rippleSeconds.value).toBe(0);
    expect(state.eggs.at(-1)?.frame.rain).toBe(0);
    const eggs = state.eggs.length;
    runtime.playEgg("gg");
    runtime.ripple();
    runFor(0.3, clock);
    expect(story.rippleSeconds.value).toBe(0);
    expect(state.eggs).toHaveLength(eggs);
  });

  test("REQ-MOT-03 a carry the page sent wrong is ignored, and a paused field keeps one until it runs", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.setStory("hero", 0);
    runtime.carry({ type: "spin" } as unknown as Parameters<
      typeof runtime.carry
    >[0]);
    runtime.carry(undefined as unknown as null);
    runtime.run();
    const clock = runFor(0.2);
    expect(state.carrySteps.every((at) => at.kind === CARRY_KIND.none)).toBe(
      true,
    );

    runtime.pause();
    runtime.carry({ type: "gather" });
    expect(state.carrySteps.at(-1)?.kind).toBe(CARRY_KIND.none);
    state.carrySteps.length = 0;
    runtime.run();
    runFor(1 / 60, clock);
    expect(state.carrySteps[0]).toEqual({
      kind: CARRY_KIND.gather,
      first: 1,
      seat: 1,
    });
  });

  test("REQ-MOT-03 REQ-ENG-07 a disposed runtime ignores a carry", async () => {
    const { options } = mount();
    const runtime = await createRuntime(options);
    runtime.run();
    state.loop?.(16);
    await runtime.dispose();
    expect(() => runtime.carry({ type: "scatter" })).not.toThrow();
    expect(fakes.carry.kind.value).toBe(CARRY_KIND.none);
    // A re-form writes its targets at the call itself: none here.
    expect(() => runtime.carry(reform(true))).not.toThrow();
    expect(state.carryTargets).toEqual([]);
  });
});
