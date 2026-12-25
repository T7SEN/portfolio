// @vitest-environment node
import { describe, expect, test } from "vitest";

import { CARRY_GATHER_MS, CARRY_REFORM_MS, CARRY_SCATTER_MS } from "../story";
import {
  DOT_CARRY_LIGHT,
  GATHER_FADE_IN,
  REFORM_ARC_SPAN,
  REFORM_DRIFT_FADE,
  REFORM_LIGHT_LAND,
  SCATTER_TURN,
  burstKick,
  carryLook,
  fitPicture,
  CARRY_DARK,
  CARRY_KIND,
  CARRY_NONE,
  CARRY_REST,
  CARRY_TRAITS,
  DOT_BACK,
  DOT_CENTRE_LIGHT,
  DOT_GONE,
  FRAME_BACK,
  FRAME_GONE,
  GATHER_DELAY_DOT_TO,
  GATHER_DELAY_SEEN,
  GATHER_LAND,
  LETTER_ALPHA,
  MAX_LINES,
  PICTURE_SHARE,
  PICTURE_STEP_PX,
  PICTURE_TONE,
  REFORM_BURST,
  REFORM_BURST_MAX_PX,
  REFORM_DELAY,
  REFORM_FADE_FROM,
  REFORM_LAND,
  SCATTER_LIFT,
  SCATTER_START,
  TARGET_CAPACITY,
  TITLE_SHARE,
  TITLE_STEP_PX,
  TITLE_TONE,
  alphaPoints,
  areaShare,
  bow,
  boxOf,
  carryCentre,
  carryFrom,
  carryLength,
  carryLights,
  carryMoment,
  cleanCarry,
  edgeStart,
  fitLine,
  gatherStart,
  outwardFrom,
  packTargets,
  pictureGrid,
  reformStart,
  scatterLight,
  scatterMotion,
  scatterPath,
  scatterSpread,
  stepGather,
  stepReform,
  stepScatter,
  targetClass,
  type Body,
} from "./carry";
import { AMBIENT_TONE, ON_SCREEN } from "./halftone-rules";
import { trait } from "./story";

// The frame rates a field steps at: a slow phone, the common display and
// this PC's 240 Hz one. The runtime never steps more than a thirtieth.
const STEPS = [1 / 30, 1 / 60, 1 / 240] as const;

/** A fixed list of seeds, each number from -1 to 1, as the simulation makes. */
function seeds(count: number): Array<[number, number, number]> {
  let state = 7;
  const next = () => {
    state = (state * 16807) % 2147483647;
    return (state / 2147483647) * 2 - 1;
  };
  return Array.from({ length: count }, () => [next(), next(), next()]);
}

const traitOf = (
  name: keyof typeof CARRY_TRAITS,
  seed: readonly [number, number, number],
) => trait(CARRY_TRAITS[name], seed[0], seed[1], seed[2]);

describe("the carry's lengths and moments", () => {
  test("REQ-MOT-02 REQ-MOT-03 a scatter lasts about 0.9 s, a re-form about 1.3 s and a gather about 1.4 s, the lengths the page times its side by", () => {
    expect(carryLength("scatter")).toBe(CARRY_SCATTER_MS / 1000);
    expect(carryLength("reform")).toBe(CARRY_REFORM_MS / 1000);
    expect(carryLength("gather")).toBe(CARRY_GATHER_MS / 1000);
    expect(CARRY_SCATTER_MS).toBeGreaterThanOrEqual(800);
    expect(CARRY_SCATTER_MS).toBeLessThanOrEqual(1000);
    expect(CARRY_REFORM_MS).toBeGreaterThanOrEqual(1200);
    expect(CARRY_REFORM_MS).toBeLessThanOrEqual(1400);
    expect(CARRY_GATHER_MS).toBeGreaterThanOrEqual(1300);
    expect(CARRY_GATHER_MS).toBeLessThanOrEqual(1500);
  });

  test("REQ-MOT-03 a scatter nearly doubles the moving light, fades it to nothing by its end and takes the hero's dot and the frame's lattice away first", () => {
    expect(scatterLight(0)).toBe(1);
    expect(scatterLight(1)).toBe(0);
    let peak = 0;
    for (let step = 0; step <= 200; step += 1) {
      const light = scatterLight(step / 200);
      expect(light).toBeGreaterThanOrEqual(0);
      peak = Math.max(peak, light);
    }
    expect(peak).toBeLessThanOrEqual(1 + SCATTER_LIFT);
    expect(peak).toBeGreaterThan(1.8);

    const seconds = carryLength("scatter");
    const start = carryMoment("scatter", 0, CARRY_REST);
    expect(start).toMatchObject({
      kind: CARRY_KIND.scatter,
      hero: 1,
      frame: 1,
    });
    const gone = carryMoment("scatter", DOT_GONE * seconds, CARRY_REST);
    expect(gone.hero).toBe(0);
    expect(carryMoment("scatter", FRAME_GONE * seconds, CARRY_REST).frame).toBe(
      0,
    );
    expect(carryMoment("scatter", seconds, CARRY_REST)).toEqual({
      kind: CARRY_KIND.held,
      done: true,
      ...CARRY_DARK,
      fade: 0,
      white: 0,
    });
  });

  test("REQ-MOT-02 a re-form holds the title and picture's light until its fade, turns their densest cells white as they land and is held dark at its end", () => {
    const seconds = carryLength("reform");
    expect(carryMoment("reform", 0.5 * seconds, CARRY_REST).fade).toBe(1);
    expect(
      carryMoment("reform", REFORM_FADE_FROM * seconds, CARRY_REST).fade,
    ).toBe(1);
    expect(carryMoment("reform", 0.99 * seconds, CARRY_REST).fade).toBeLessThan(
      0.01,
    );
    expect(carryMoment("reform", 0, CARRY_REST).white).toBe(0);
    expect(
      carryMoment("reform", REFORM_LAND * seconds, CARRY_REST).white,
    ).toBeCloseTo(1, 9);
    expect(carryMoment("reform", seconds, CARRY_REST).kind).toBe(
      CARRY_KIND.held,
    );
  });

  test("REQ-MOT-03 a gather starts from what it is given, lights the dot again over its last quarter and the lattice from FRAME_BACK, and ends as no carry at all", () => {
    const seconds = carryLength("gather");
    const from = { light: 0.3, hero: 0.2, frame: 0 };
    expect(carryMoment("gather", 0, from)).toMatchObject({
      kind: CARRY_KIND.gather,
      light: 0.3,
      hero: 0.2,
      frame: 0,
    });
    expect(carryMoment("gather", DOT_BACK * seconds, from).hero).toBe(0.2);
    expect(carryMoment("gather", FRAME_BACK * seconds, from).frame).toBe(0);
    expect(carryMoment("gather", 0.999 * seconds, from).hero).toBeGreaterThan(
      0.99,
    );
    expect(carryMoment("gather", seconds, from)).toEqual(CARRY_NONE);
  });

  test("REQ-MOT-03 the next move starts from what one under way leaves: its light, its dot and its lattice; a gather leaves the particles' own light", () => {
    const scatter = carryMoment("scatter", 0.5, CARRY_REST);
    expect(carryFrom(scatter)).toEqual({
      light: scatter.light,
      hero: scatter.hero,
      frame: scatter.frame,
    });
    const gather = carryMoment("gather", 0.5, CARRY_DARK);
    expect(carryFrom(gather).light).toBe(1);
  });

  test("REQ-MOT-03 the scatter's centre is the hero's dot while the dot shows, else the middle of the screen", () => {
    expect(carryCentre({ x: 1, y: 0.5 }, 1)).toEqual({ x: 1, y: 0.5 });
    expect(carryCentre({ x: 1, y: 0.5 }, DOT_CENTRE_LIGHT)).toEqual({
      x: 0,
      y: 0,
    });
  });
});

describe("the scatter's path", () => {
  test("REQ-MOT-03 each particle flies its whole way by the scatter's end, faster and faster, and its own spread sets how far", () => {
    expect(scatterPath(0)).toBe(0);
    expect(scatterPath(1)).toBeCloseTo(1, 12);
    let before = 0;
    let speedBefore = 0;
    for (let step = 1; step <= 100; step += 1) {
      const now = scatterPath(step / 100);
      const speed = now - before;
      expect(speed).toBeGreaterThan(speedBefore);
      speedBefore = speed;
      before = now;
    }
    expect(scatterSpread(0)).toBeCloseTo(0.2, 12);
    expect(scatterSpread(1)).toBeCloseTo(1.4, 12);
    // More far than near, so the burst fills a disc as it grows.
    expect(scatterSpread(0.25)).toBeCloseTo(0.8, 12);
  });

  test("REQ-MOT-03 REQ-ENG-05 stepped as the compute node steps it, its way out taken again from its place on every step and leaning, a scattering particle flies its whole distance to within 4% and ends within 20 degrees of the straight line", () => {
    const seconds = carryLength("scatter");
    const distance = 5;
    for (const step of STEPS) {
      for (const from of [0.03, 0.22, 2]) {
        for (const turn of [-SCATTER_TURN, 0, SCATTER_TURN]) {
          let body: Body = { x: from, y: 0, vx: 0, vy: 0 };
          const frames = Math.round(seconds / step);
          for (let frame = 0; frame < frames; frame += 1) {
            const way = outwardFrom({ x: 0, y: 0 }, body, turn, { x: 1, y: 0 });
            body = stepScatter(body, way, distance, seconds, frame === 0, step);
          }
          const flown = Math.hypot(body.x - from, body.y);
          expect(Math.abs(flown / distance - 1)).toBeLessThan(0.04);
          const off =
            Math.abs(Math.atan2(body.y, body.x - from)) - Math.abs(turn);
          expect(off).toBeLessThan((20 * Math.PI) / 180);
        }
      }
    }
  });

  test("REQ-MOT-03 REQ-ENG-05 along one straight way a scattering particle lands within 4% of its way at every frame rate", () => {
    const seconds = carryLength("scatter");
    const distance = 9;
    for (const step of STEPS) {
      let body: Body = { x: 0.2, y: -0.1, vx: 0.3, vy: 0.1 };
      const way = outwardFrom({ x: 0, y: 0 }, body, 0);
      const frames = Math.round(seconds / step);
      for (let frame = 0; frame < frames; frame += 1) {
        body = stepScatter(body, way, distance, seconds, frame === 0, step);
      }
      const flown = Math.hypot(body.x - 0.2, body.y + 0.1);
      expect(Math.abs(flown / distance - 1)).toBeLessThan(0.04);
      // Outward, along its line.
      expect((body.x - 0.2) * way.x + (body.y + 0.1) * way.y).toBeCloseTo(
        flown,
        6,
      );
    }
    const { speed, accel } = scatterMotion(distance, seconds);
    expect(speed * seconds).toBeCloseTo(SCATTER_START * distance, 9);
    expect((accel * seconds * seconds) / 2).toBeCloseTo(
      (1 - SCATTER_START) * distance,
      9,
    );
  });

  test("REQ-MOT-03 a particle on the centre itself still flies out, along its own way, and every way is a unit one", () => {
    const fallback = { x: 0, y: 1 };
    const way = outwardFrom(
      { x: 0.5, y: 0.5 },
      { x: 0.5, y: 0.5 },
      0,
      fallback,
    );
    expect(way.x).toBeCloseTo(0, 6);
    expect(way.y).toBeCloseTo(1, 6);
    for (const turn of [-0.3, 0, 0.25]) {
      const leant = outwardFrom({ x: 0, y: 0 }, { x: 2, y: -1 }, turn);
      expect(Math.hypot(leant.x, leant.y)).toBeCloseTo(1, 9);
    }
  });
});

describe("the re-form's flights", () => {
  /** A particle's whole re-form, stepped, in CSS pixels. */
  function flyReform(
    seed: readonly [number, number, number],
    target: { x: number; y: number } | null,
    step: number,
    until: number,
  ) {
    const seconds = carryLength("reform");
    const start = reformStart(traitOf("delay", seed), seconds);
    const kick = burstKick(
      traitOf("kick", seed),
      traitOf("speed", seed),
      1,
      seconds,
    );
    let body: Body = { x: 640, y: 400, vx: 20, vy: -10 };
    const frames = Math.round(until / step);
    for (let frame = 0; frame < frames; frame += 1) {
      const clock = (frame + 1) * step;
      body = stepReform(
        body,
        target,
        kick,
        clock,
        start,
        seconds,
        frame === 0,
        step,
      );
    }
    return body;
  }

  test("REQ-MOT-02 REQ-ENG-05 every particle with a point is on it, to within 1% of its way, by 70% of the re-form at every frame rate", () => {
    const seconds = carryLength("reform");
    for (const step of STEPS) {
      for (const seed of seeds(200)) {
        const target = {
          x: 640 + 1200 * seed[0],
          y: 400 + 700 * seed[1],
        };
        const way = Math.hypot(target.x - 640, target.y - 400);
        const landed = flyReform(seed, target, step, REFORM_LAND * seconds);
        const left = Math.hypot(landed.x - target.x, landed.y - target.y);
        expect(left).toBeLessThanOrEqual(Math.max(0.01 * way, 1));
      }
    }
  });

  test("REQ-MOT-02 its burst kicks it a few pixels first, and a particle with no point drifts on and stays near where it burst from", () => {
    const seconds = carryLength("reform");
    for (const seed of seeds(100)) {
      const burst = flyReform(
        seed,
        { x: 0, y: 0 },
        1 / 60,
        REFORM_BURST * seconds,
      );
      const moved = Math.hypot(burst.x - 640, burst.y - 400);
      expect(moved).toBeGreaterThan(5);
      expect(moved).toBeLessThan(REFORM_BURST_MAX_PX * 1.6);
      const drifted = flyReform(seed, null, 1 / 60, seconds);
      const far = Math.hypot(drifted.x - 640, drifted.y - 400);
      expect(far).toBeLessThan(REFORM_BURST_MAX_PX * 5);
    }
  });

  test("REQ-MOT-02 flights start after the burst, each at its own moment, all in time to land, and bow most halfway through", () => {
    const seconds = carryLength("reform");
    for (const seed of seeds(100)) {
      const start = reformStart(traitOf("delay", seed), seconds);
      expect(start).toBeGreaterThanOrEqual(REFORM_BURST * seconds);
      expect(start).toBeLessThanOrEqual(
        (REFORM_BURST + REFORM_DELAY) * seconds + 1e-9,
      );
    }
    expect(bow(0, 1)).toBe(0);
    expect(bow(0.5, 1)).toBe(1);
    expect(bow(1, 1)).toBe(0);
    expect(bow(-1, 1)).toBe(0);
  });

  test("REQ-MOT-02 three in ten particles fly into the title and five in ten into the picture; with no picture on the first screen its share drifts", () => {
    const counts = { title: 0, picture: 0, none: 0 };
    const all = seeds(20_000);
    for (const seed of all) {
      const found = targetClass(traitOf("pick", seed), 10, 10);
      counts[found ?? "none"] += 1;
    }
    expect(counts.title / all.length).toBeCloseTo(TITLE_SHARE, 1);
    expect(counts.picture / all.length).toBeCloseTo(PICTURE_SHARE, 1);
    expect(targetClass(0.5, 10, 0)).toBeNull();
    expect(targetClass(0.1, 0, 10)).toBeNull();
    expect(targetClass(0.1, 10, 0)).toBe("title");
    expect(targetClass(0.95, 10, 10)).toBeNull();
  });
});

describe("the gather's flights", () => {
  test("REQ-MOT-03 REQ-ENG-05 every particle is in its place, to within 1% of its way, by GATHER_LAND of the gather at every frame rate, the dot's own last", () => {
    const seconds = carryLength("gather");
    for (const step of STEPS) {
      for (const seed of seeds(200)) {
        for (const inDot of [false, true]) {
          const start = gatherStart(traitOf("delay", seed), inDot, seconds);
          let body: Body = {
            x: 1500 * seed[0],
            y: 1000 * seed[1],
            vx: 0,
            vy: 0,
          };
          const way = Math.hypot(body.x - 30, body.y - 20);
          const frames = Math.round((GATHER_LAND * seconds) / step);
          for (let frame = 0; frame < frames; frame += 1) {
            body = stepGather(
              body,
              { x: 30, y: 20 },
              (frame + 1) * step,
              start,
              seconds,
              step,
            );
          }
          const left = Math.hypot(body.x - 30, body.y - 20);
          expect(left).toBeLessThanOrEqual(Math.max(0.01 * way, 0.5));
        }
      }
    }
  });

  test("REQ-MOT-03 a particle holds still until its own start, the dot's own particles after the rest", () => {
    const seconds = carryLength("gather");
    const body = { x: 5, y: 5, vx: 1, vy: 1 };
    const held = stepGather(body, { x: 0, y: 0 }, 0.01, 0.2, seconds, 1 / 60);
    expect(held.x).toBe(5);
    expect(held.y).toBe(5);
    expect(Math.abs(held.vx) + Math.abs(held.vy)).toBe(0);
    for (const seed of seeds(100)) {
      const delay = traitOf("delay", seed);
      expect(gatherStart(delay, false, seconds)).toBeLessThanOrEqual(
        GATHER_DELAY_SEEN * seconds + 1e-9,
      );
      expect(gatherStart(delay, true, seconds)).toBeLessThanOrEqual(
        GATHER_DELAY_DOT_TO * seconds + 1e-9,
      );
    }
  });

  test("REQ-MOT-03 from beyond the edges: a particle starts past the screen's edge, on the line from the centre through its place", () => {
    const frame = { halfWidth: 3.7, halfHeight: 2.3 };
    const centres = [
      { x: 0, y: 0 },
      { x: 1.2, y: 1.5 },
      { x: -2, y: -1 },
    ];
    for (const centre of centres) {
      for (const seed of seeds(60)) {
        const place = {
          x: centre.x + seed[0] * 2,
          y: centre.y + seed[1] * 2,
        };
        const start = edgeStart(centre, place, frame, 0, 0.1);
        const outside =
          Math.abs(start.x) >= frame.halfWidth - 1e-6 ||
          Math.abs(start.y) >= frame.halfHeight - 1e-6;
        expect(outside).toBe(true);
        // On the line from the centre through the place, beyond it.
        const way = outwardFrom(centre, place, 0);
        const along =
          (start.x - centre.x) * way.x + (start.y - centre.y) * way.y;
        const across =
          (start.x - centre.x) * way.y - (start.y - centre.y) * way.x;
        expect(Math.abs(across)).toBeLessThan(1e-6);
        expect(along).toBeGreaterThan(
          Math.hypot(place.x - centre.x, place.y - centre.y) - 1e-6,
        );
      }
    }
  });
});

describe("the carry's look on one particle", () => {
  const lights = { title: 0.6, picture: 0.4 };
  const particle = { delay: 0, arc: 1, inDot: false, target: null } as const;

  test("REQ-MOT-02 REQ-MOT-03 a particle has its own light with no carry, none while held, and the hero dot's own are dimmed while a carry moves them", () => {
    expect(carryLook(CARRY_NONE, 0, 1, particle, lights).factor).toBe(1);
    const held = carryMoment("scatter", 9, CARRY_REST);
    expect(carryLook(held, 1, 1, particle, lights).factor).toBe(0);
    const start = carryMoment("scatter", 0, CARRY_REST);
    const inDot = { ...particle, inDot: true };
    expect(carryLook(start, 0, 1, inDot, lights).factor).toBe(DOT_CARRY_LIGHT);
  });

  test("REQ-MOT-02 in a re-form a particle with a point takes the point's light over the first part of its flight, and one with none has faded before the end", () => {
    const seconds = carryLength("reform");
    const at = (share: number, target: "title" | "picture" | null) =>
      carryLook(
        carryMoment("reform", share * seconds, CARRY_REST),
        share * seconds,
        seconds,
        { ...particle, target },
        lights,
      );
    expect(at(REFORM_BURST, "title").landed).toBe(0);
    const landed = at(REFORM_BURST + REFORM_LIGHT_LAND, "picture");
    expect(landed.landed).toBeCloseTo(1, 9);
    expect(landed.point).toBe(lights.picture);
    expect(at(REFORM_LAND, "title").point).toBe(lights.title);
    expect(at(REFORM_BURST, null).factor).toBe(1);
    expect(at(REFORM_BURST + REFORM_DRIFT_FADE, null).factor).toBeCloseTo(0, 9);
    // Its bow is gone before it lands, and one with no point has none.
    expect(at(REFORM_BURST + REFORM_ARC_SPAN / 2, "title").bow).toBeGreaterThan(
      0,
    );
    expect(at(REFORM_LAND, "title").bow).toBeCloseTo(0, 9);
    expect(at(0.5, null).bow).toBe(0);
  });

  test("REQ-MOT-03 in a gather a particle keeps the light it came with until its own start, then is lit whole within GATHER_FADE_IN", () => {
    const seconds = carryLength("gather");
    const at = (share: number) =>
      carryLook(
        carryMoment("gather", share * seconds, CARRY_DARK),
        share * seconds,
        seconds,
        { ...particle, delay: 1 },
        lights,
      ).factor;
    expect(at(GATHER_DELAY_SEEN)).toBe(0);
    expect(at(GATHER_DELAY_SEEN + GATHER_FADE_IN)).toBeCloseTo(1, 9);
  });

  test("REQ-MOT-03 the hero dot's own particles come in from every side, not one", () => {
    const frame = { halfWidth: 3.7, halfHeight: 2.3 };
    const sides = new Set<string>();
    for (let index = 0; index < 8; index += 1) {
      const angle = (index / 8) * 2 * Math.PI;
      const start = edgeStart(
        { x: 0, y: 0 },
        { x: 0.01, y: 0 },
        frame,
        0,
        0.1,
        {
          x: Math.cos(angle),
          y: Math.sin(angle),
        },
      );
      sides.add(
        `${Math.sign(Math.round(start.x))} ${Math.sign(Math.round(start.y))}`,
      );
    }
    expect(sides.size).toBeGreaterThanOrEqual(6);
  });
});

describe("the re-form's targets", () => {
  test("REQ-MOT-02 a picture with more points than there is room for takes a wider even grid instead of losing points", () => {
    const stage = { x: 0, y: 0, halfWidth: 0.6, halfHeight: 0.45 };
    const small = fitPicture({ ...stage, halfHeight: 0.1 }, 1280, 800, 4000);
    expect(small.step).toBe(PICTURE_STEP_PX);
    const tall = fitPicture(stage, 1947, 1378, 4000);
    expect(tall.step).toBeGreaterThan(PICTURE_STEP_PX);
    const count = tall.points.length / 2;
    expect(count).toBeLessThanOrEqual(TARGET_CAPACITY - 4000);
    expect(count).toBeGreaterThan(0.9 * (TARGET_CAPACITY - 4000));
    // Every point is kept, each with the wider share round it.
    const packed = packTargets(
      Array.from({ length: 8000 }, () => 10),
      tall.points,
      1947,
      1378,
      { pictureStep: tall.step },
    );
    expect(packed.pictureCount).toBe(count);
    expect(packed.data[4000 * 4 + 2]).toBeCloseTo(tall.step / 1947, 6);
  });

  test("REQ-MOT-02 a move from the page is copied and made safe: broken lines dropped, at most four kept, a picture with no size taken as none, anything else ignored", () => {
    expect(cleanCarry(null)).toBeNull();
    expect(cleanCarry({ type: "scatter" })).toEqual({ type: "scatter" });
    expect(cleanCarry({ type: "gather", extra: 1 })).toEqual({
      type: "gather",
    });
    expect(cleanCarry({ type: "spin" })).toBeUndefined();
    expect(cleanCarry(undefined)).toBeUndefined();
    expect(cleanCarry("scatter")).toBeUndefined();

    const stage = { x: 0, y: 0.5, halfWidth: 0.3, halfHeight: 0.05 };
    const lines = [
      { text: "  Coup  ", stage },
      { text: "", stage },
      { text: "Broken", stage: { ...stage, x: Number.NaN } },
      { text: "Flat", stage: { ...stage, halfHeight: 0 } },
      ...Array.from({ length: 6 }, (_, index) => ({
        text: `L${index}`,
        stage,
      })),
    ];
    const clean = cleanCarry({
      type: "reform",
      title: { lines, font: "700 48px Unbounded" },
      picture: { x: 0, y: 0, halfWidth: 0, halfHeight: 0.2 },
    });
    expect(clean).toEqual({
      type: "reform",
      title: {
        lines: [
          { text: "Coup", stage },
          ...Array.from({ length: MAX_LINES - 1 }, (_, index) => ({
            text: `L${index}`,
            stage,
          })),
        ],
        font: "700 48px Unbounded",
      },
      picture: null,
    });
    if (clean?.type === "reform") {
      expect(clean.title.lines[0]?.stage).not.toBe(stage);
    }
  });

  test("REQ-MOT-02 a line drawn at the page's font fits its box, keeping its shape, centred in it", () => {
    const box = { width: 400, height: 60 };
    const wide = fitLine({ advance: 800, ascent: 40, descent: 10 }, box);
    expect(wide.scale).toBeCloseTo(0.5, 9);
    expect(wide.x).toBeCloseTo(0, 9);
    expect(wide.baseline).toBeCloseTo((60 - 25) / 2 + 20, 9);
    const tall = fitLine({ advance: 100, ascent: 90, descent: 30 }, box);
    expect(tall.scale).toBeCloseTo(0.5, 9);
    expect(tall.x).toBeCloseTo((400 - 50) / 2, 9);
  });

  test("REQ-MOT-02 the letters' pixels are taken every step from the drawn alpha, moved onto the screen", () => {
    const width = 6;
    const height = 4;
    const rgba = new Uint8ClampedArray(width * height * 4);
    const set = (x: number, y: number, alpha: number) => {
      rgba[(y * width + x) * 4 + 3] = alpha;
    };
    set(0, 0, 255);
    set(2, 0, LETTER_ALPHA);
    set(4, 2, LETTER_ALPHA - 1);
    set(1, 1, 255);
    expect(alphaPoints(rgba, width, height, 2, 100, 50)).toEqual([
      100.5, 50.5, 102.5, 50.5,
    ]);
  });

  test("REQ-MOT-02 the picture's grid fills its box every step, cut to the screen", () => {
    const stage = { x: 0, y: 0, halfWidth: 0.5, halfHeight: 0.5 };
    expect(boxOf(stage, 800, 400)).toEqual({
      left: 200,
      top: 100,
      width: 400,
      height: 200,
    });
    const grid = pictureGrid(stage, 800, 400, PICTURE_STEP_PX);
    expect(grid.length / 2).toBe(
      (400 / PICTURE_STEP_PX) * (200 / PICTURE_STEP_PX),
    );
    // A box half below the screen keeps only its part on it.
    const low = pictureGrid(
      { x: 0, y: -1, halfWidth: 0.5, halfHeight: 0.5 },
      800,
      400,
      PICTURE_STEP_PX,
    );
    expect(low.length / 2).toBe(
      (400 / PICTURE_STEP_PX) * (100 / PICTURE_STEP_PX),
    );
    for (let index = 1; index < low.length; index += 2) {
      expect(low[index]).toBeLessThan(400);
    }
  });

  test("REQ-MOT-02 the targets hold the title's points first, then the picture's, in normalised device coordinates with half a step to land in, and an even part of each past the capacity", () => {
    const packed = packTargets([0, 0, 800, 400], [400, 200], 800, 400, {
      capacity: 8,
    });
    expect(packed.titleCount).toBe(2);
    expect(packed.pictureCount).toBe(1);
    const expected = [
      -1,
      1,
      TITLE_STEP_PX / 800,
      TITLE_STEP_PX / 400,
      1,
      -1,
      TITLE_STEP_PX / 800,
      TITLE_STEP_PX / 400,
      0,
      0,
      PICTURE_STEP_PX / 800,
      PICTURE_STEP_PX / 400,
    ];
    // Single precision, as the texture holds them.
    for (const [index, value] of expected.entries()) {
      expect(packed.data[index]).toBeCloseTo(value, 6);
    }

    const many = (count: number) =>
      Array.from({ length: count * 2 }, (_, index) => index);
    const full = packTargets(many(20_000), many(20_000), 800, 400);
    expect(full.titleCount).toBe(TARGET_CAPACITY / 2);
    expect(full.pictureCount).toBe(TARGET_CAPACITY / 2);
    const few = packTargets(many(20_000), many(100), 800, 400);
    expect(few.pictureCount).toBe(100);
    expect(few.titleCount).toBe(TARGET_CAPACITY - 100);
    expect(few.data).toHaveLength(TARGET_CAPACITY * 4);
  });

  test("REQ-MOT-02 a landed particle's light brings the title's cells to TITLE_TONE and the picture's to PICTURE_TONE at any particle count, never dimmer than a trace nor brighter than one", () => {
    const titleArea = areaShare(4000, TITLE_STEP_PX, 1280, 800);
    const pictureArea = areaShare(8000, PICTURE_STEP_PX, 1280, 800);
    const { title, picture } = carryLights(titleArea, pictureArea);
    expect(
      (title * TITLE_SHARE * AMBIENT_TONE) / (titleArea * ON_SCREEN),
    ).toBeCloseTo(TITLE_TONE, 6);
    expect(
      (picture * PICTURE_SHARE * AMBIENT_TONE) / (pictureArea * ON_SCREEN),
    ).toBeCloseTo(PICTURE_TONE, 6);
    expect(carryLights(0, 0)).toEqual({ title: 0.02, picture: 0.02 });
    expect(carryLights(1, 1)).toEqual({ title: 1, picture: 1 });
    expect(carryLights(Number.NaN, 0).title).toBe(0.02);
  });
});
