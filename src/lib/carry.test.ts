import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CARRY_REFORM_MS, CARRY_SCATTER_MS } from "@/engine/story";
import type { CarryMove, Tier } from "@/engine/types";

import {
  CARRY_AWAIT_MS,
  CARRY_FADE_MS,
  CARRY_MARGIN_MS,
  type CarryTarget,
  createCarryRequest,
  createCarryStore,
  isLiveCarry,
  planLeave,
} from "./carry";

const TARGET: CarryTarget = {
  title: {
    lines: [
      {
        text: "Coup Online",
        stage: { x: -0.4, y: 0.5, halfWidth: 0.3, halfHeight: 0.06 },
      },
    ],
    font: "700 64px Unbounded",
  },
  picture: { x: 0, y: -0.4, halfWidth: 0.6, halfHeight: 0.3 },
};

/** The stores and the window a carry reads, all in the test's hand. */
function scene({
  tier = 1 as Tier | null,
  ready = true,
  calm = false,
  cover = null as string | null,
  hidden = false,
} = {}) {
  const state = { tier, ready, calm, cover, hidden };
  const html = document.createElement("html");
  const view = {
    document: {
      documentElement: html,
      get hidden() {
        return state.hidden;
      },
    },
  } as unknown as Window;
  const sent: Array<CarryMove | null> = [];
  const watchers = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    // One entry for each subscription, as each store keeps its own.
    const watcher = () => listener();
    watchers.add(watcher);
    return () => {
      watchers.delete(watcher);
    };
  };
  const tierSnapshot = () => ({
    tier: state.tier,
    reason: null,
    ready: state.ready,
    particles: null,
    look: null,
  });
  const calmSnapshot = () => ({
    calm: state.calm,
    system: false,
    chosen: state.calm,
  });
  const request = createCarryRequest({
    tier: { getSnapshot: tierSnapshot },
    calm: { getSnapshot: calmSnapshot },
    bridge: { carry: (move) => sent.push(move) },
    win: () => {
      if (state.cover === null) html.removeAttribute("data-loader");
      else html.setAttribute("data-loader", state.cover);
      return view;
    },
  });
  const store = createCarryStore({
    request,
    tier: { getSnapshot: tierSnapshot, subscribe },
    calm: { getSnapshot: calmSnapshot, subscribe },
  });
  /** Changes the stores and tells whoever listens to them. */
  const change = (next: Partial<typeof state>) => {
    Object.assign(state, next);
    for (const listener of [...watchers]) listener();
  };
  const holds: Array<string | null> = [];
  store.subscribe(() => holds.push(store.getSnapshot().hold));
  return { state, request, store, sent, holds, watchers, change };
}

const types = (sent: Array<CarryMove | null>) =>
  sent.map((move) => (move === null ? null : move.type));

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("leaving home", () => {
  it("REQ-MOT-03 a live tier drawn with calm off scatters on the way to any page but a study", () => {
    for (const to of ["/work", "/about", "/contact", "/privacy", "/v1"]) {
      for (const tier of [1, 2] as const) {
        expect(planLeave("/", to, { tier, ready: true }, false)).toBe(
          "scatter",
        );
      }
    }
  });

  it("REQ-MOT-02 a study opened from home on a live tier re-forms", () => {
    expect(
      planLeave("/", "/work/coup-online", { tier: 1, ready: true }, false),
    ).toBe("reform");
    expect(
      planLeave("/", "/work/t7sen-url", { tier: 2, ready: true }, false),
    ).toBe("reform");
  });

  it("REQ-MOT-03 REQ-A11Y-03 tier 3's still and the calm field fade instead", () => {
    expect(planLeave("/", "/work", { tier: 3, ready: true }, false)).toBe(
      "fade",
    );
    expect(
      planLeave("/", "/work/archelab", { tier: 3, ready: true }, false),
    ).toBe("fade");
    expect(planLeave("/", "/about", { tier: 1, ready: true }, true)).toBe(
      "fade",
    );
    expect(
      planLeave("/", "/work/archelab", { tier: 2, ready: true }, true),
    ).toBe("fade");
  });

  it("REQ-MOT-03 nothing is carried before the field has drawn, or on a move that does not leave home", () => {
    expect(planLeave("/", "/work", { tier: 1, ready: false }, false)).toBe(
      null,
    );
    expect(planLeave("/", "/work", { tier: null, ready: false }, false)).toBe(
      null,
    );
    expect(planLeave("/work", "/about", { tier: 1, ready: true }, false)).toBe(
      null,
    );
    expect(planLeave("/work", "/", { tier: 1, ready: true }, false)).toBe(null);
    expect(planLeave("/", "/", { tier: 1, ready: true }, false)).toBe(null);
  });

  it("REQ-MOT-02 REQ-MOT-03 only the live holds lay the carry's veil", () => {
    expect(isLiveCarry("scatter")).toBe(true);
    expect(isLiveCarry("await")).toBe(true);
    expect(isLiveCarry("reform")).toBe(true);
    expect(isLiveCarry("fade")).toBe(false);
    expect(isLiveCarry(null)).toBe(false);
  });
});

describe("carry requests", () => {
  it("REQ-MOT-03 a live field drawn with calm off sends the move and says it played", () => {
    for (const tier of [1, 2] as const) {
      const { request, sent } = scene({ tier });
      expect(request.send({ type: "scatter" })).toEqual({ played: true });
      expect(types(sent)).toEqual(["scatter"]);
    }
  });

  it("REQ-MOT-03 A14 tier 3, calm, and a field not on screen send nothing and say why", () => {
    const cases = [
      [{ tier: 3 as const }, "still"],
      [{ calm: true }, "calm"],
      [{ tier: null }, "not-drawn"],
      [{ ready: false }, "not-drawn"],
      [{ cover: "up" }, "not-drawn"],
      [{ hidden: true }, "not-drawn"],
    ] as const;
    for (const [setting, reason] of cases) {
      const { request, sent } = scene(setting);
      expect(request.send({ type: "gather" })).toEqual({
        played: false,
        reason,
      });
      expect(request.check()).toEqual({ played: false, reason });
      expect(sent).toEqual([]);
    }
  });

  it("REQ-MOT-03 a cover that has lifted no longer counts, and ending a carry is always sent", () => {
    const { request, sent } = scene({ cover: "done", tier: 3 });
    request.end();
    expect(sent).toEqual([null]);
    expect(scene({ cover: "done" }).request.check()).toEqual({ played: true });
  });
});

describe("the carry store", () => {
  it("REQ-MOT-03 leaving home for a page scatters the field and holds the wrapper for the scatter and a margin, then ends the carry", () => {
    const { store, sent, holds } = scene();
    store.move("/", "/about");
    expect(types(sent)).toEqual(["scatter"]);
    expect(store.getSnapshot()).toEqual({ hold: "scatter", id: 1 });

    vi.advanceTimersByTime(CARRY_SCATTER_MS + CARRY_MARGIN_MS - 1);
    expect(store.getSnapshot().hold).toBe("scatter");
    vi.advanceTimersByTime(1);
    expect(store.getSnapshot().hold).toBeNull();
    expect(types(sent)).toEqual(["scatter", null]);
    expect(holds).toEqual(["scatter", null]);
  });

  it("REQ-MOT-02 leaving home for a study waits for the measure, then re-forms with the title and picture", () => {
    const { store, sent } = scene();
    store.move("/", "/work/coup-online");
    expect(sent).toEqual([]);
    expect(store.getSnapshot()).toEqual({ hold: "await", id: 1 });

    expect(store.reform(1, TARGET)).toBe(true);
    expect(sent).toEqual([
      { type: "reform", title: TARGET.title, picture: TARGET.picture },
    ]);
    expect(store.getSnapshot()).toEqual({ hold: "reform", id: 1 });

    vi.advanceTimersByTime(CARRY_REFORM_MS + CARRY_MARGIN_MS - 1);
    expect(store.getSnapshot().hold).toBe("reform");
    vi.advanceTimersByTime(1);
    expect(store.getSnapshot().hold).toBeNull();
    expect(types(sent)).toEqual(["reform", null]);
  });

  it("REQ-MOT-02 a picture below the first screen re-forms the title alone", () => {
    const { store, sent } = scene();
    store.move("/", "/work/archelab");
    expect(store.reform(1, { ...TARGET, picture: null })).toBe(true);
    expect(sent).toEqual([
      { type: "reform", title: TARGET.title, picture: null },
    ]);
  });

  it("REQ-MOT-02 a page with nothing to land in, or a measure that never comes, scatters the field instead", () => {
    const empty = scene();
    empty.store.move("/", "/work/coup-online");
    expect(empty.store.reform(1, null)).toBe(false);
    expect(types(empty.sent)).toEqual(["scatter"]);
    expect(empty.store.getSnapshot()).toEqual({ hold: "scatter", id: 1 });

    const late = scene();
    late.store.move("/", "/work/coup-online");
    vi.advanceTimersByTime(CARRY_AWAIT_MS - 1);
    expect(late.sent).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(types(late.sent)).toEqual(["scatter"]);
    expect(late.store.getSnapshot()).toEqual({ hold: "scatter", id: 1 });
    // The measure after the limit is too late, and is ignored.
    expect(late.store.reform(1, TARGET)).toBe(false);
    expect(types(late.sent)).toEqual(["scatter"]);
  });

  it("REQ-MOT-02 REQ-ENG-07 a hidden tab renders no frame to measure in: the wait ends at its limit and the refused scatter hides the wrapper", () => {
    const { store, state, sent } = scene();
    store.move("/", "/work/coup-online");
    state.hidden = true;
    vi.advanceTimersByTime(CARRY_AWAIT_MS);
    expect(sent).toEqual([]);
    expect(store.getSnapshot().hold).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("REQ-MOT-02 a measure for an older move, or with no move awaited, is ignored", () => {
    const { store, sent } = scene();
    expect(store.reform(0, TARGET)).toBe(false);
    store.move("/", "/work/coup-online");
    expect(store.reform(2, TARGET)).toBe(false);
    expect(sent).toEqual([]);
  });

  it("REQ-MOT-02 REQ-A11Y-03 calm turned on during the wait refuses the re-form and hides the wrapper", () => {
    const { store, state, sent } = scene();
    store.move("/", "/work/coup-online");
    state.calm = true;
    expect(store.reform(1, TARGET)).toBe(false);
    expect(sent).toEqual([]);
    expect(store.getSnapshot().hold).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("REQ-MOT-03 coming home after a scatter or a re-form gathers the field; without one nothing is sent", () => {
    const scattered = scene();
    scattered.store.move("/", "/work");
    vi.runAllTimers();
    scattered.store.move("/work", "/about");
    scattered.store.move("/about", "/");
    expect(types(scattered.sent)).toEqual(["scatter", null, "gather"]);

    const reformed = scene();
    reformed.store.move("/", "/work/coup-online");
    reformed.store.reform(1, TARGET);
    vi.runAllTimers();
    reformed.store.move("/work/coup-online", "/");
    expect(types(reformed.sent)).toEqual(["reform", null, "gather"]);

    // Once: a later visit home with no carry between sends nothing.
    reformed.state.ready = false;
    reformed.store.move("/", "/work");
    reformed.state.ready = true;
    reformed.store.move("/work", "/");
    expect(types(reformed.sent)).toEqual(["reform", null, "gather"]);

    const plain = scene({ ready: false });
    plain.store.move("/", "/work");
    plain.store.move("/work", "/");
    expect(plain.sent).toEqual([]);
  });

  it("REQ-MOT-03 REQ-LOAD-01 a move home while the field has not drawn sends no gather (the loader's cover shows instead)", () => {
    const { store, state, sent } = scene();
    store.move("/", "/work");
    vi.runAllTimers();
    state.ready = false;
    store.move("/work", "/");
    expect(types(sent)).toEqual(["scatter", null]);
  });

  it("REQ-MOT-03 a second move during a carry ends it with null and hides the wrapper at once", () => {
    const { store, sent } = scene();
    store.move("/", "/work");
    store.move("/work", "/about");
    expect(types(sent)).toEqual(["scatter", null]);
    expect(store.getSnapshot().hold).toBeNull();
    expect(vi.getTimerCount()).toBe(0);

    const reformed = scene();
    reformed.store.move("/", "/work/coup-online");
    reformed.store.reform(1, TARGET);
    reformed.store.move("/work/coup-online", "/work/archelab");
    expect(types(reformed.sent)).toEqual(["reform", null]);
    expect(reformed.store.getSnapshot().hold).toBeNull();
  });

  it("REQ-MOT-03 back home during a carry gathers from where the particles are, with no null first", () => {
    const { store, sent } = scene();
    store.move("/", "/work");
    vi.advanceTimersByTime(300);
    store.move("/work", "/");
    expect(types(sent)).toEqual(["scatter", "gather"]);
    expect(store.getSnapshot().hold).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("REQ-MOT-03 back home during a carry whose gather is refused ends the carry, so home never keeps its dark end", () => {
    const { store, state, sent } = scene();
    store.move("/", "/work");
    vi.advanceTimersByTime(300);
    state.hidden = true;
    store.move("/work", "/");
    expect(types(sent)).toEqual(["scatter", null]);
  });

  it.each([
    ["calm turned on", { calm: true }],
    ["a lost device or a tier chosen", { ready: false }],
    ["the still of tier 3", { tier: 3 as Tier }],
  ])(
    "REQ-MOT-02 REQ-MOT-03 REQ-A11Y-03 %s during a carry ends it and hides the wrapper at once, with no timer or listener left",
    (_, next) => {
      for (const to of ["/about", "/work/coup-online"]) {
        const { store, sent, watchers, change } = scene();
        store.move("/", to);
        if (to !== "/about") store.reform(1, TARGET);
        expect(watchers.size).toBe(2);
        // Another report from the live field changes nothing.
        change({});
        expect(store.getSnapshot().hold).not.toBeNull();

        change(next);
        expect(store.getSnapshot().hold).toBeNull();
        expect(sent.at(-1)).toBeNull();
        expect(watchers.size).toBe(0);
        expect(vi.getTimerCount()).toBe(0);
      }
    },
  );

  it("REQ-MOT-02 a move during the wait sends nothing: no carry was under way", () => {
    const away = scene();
    away.store.move("/", "/work/coup-online");
    away.store.move("/work/coup-online", "/work");
    expect(away.sent).toEqual([]);
    expect(away.store.getSnapshot().hold).toBeNull();

    const home = scene();
    home.store.move("/", "/work/coup-online");
    home.store.move("/work/coup-online", "/");
    expect(home.sent).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("REQ-MOT-03 REQ-TIER-03 tier 3 carries nothing: its still fades out over 0.3 s and the wrapper hides", () => {
    const { store, sent } = scene({ tier: 3 });
    store.move("/", "/work");
    expect(store.getSnapshot()).toEqual({ hold: "fade", id: 1 });
    vi.advanceTimersByTime(CARRY_FADE_MS + CARRY_MARGIN_MS);
    expect(store.getSnapshot().hold).toBeNull();
    store.move("/work", "/");
    expect(sent).toEqual([]);
  });

  it("REQ-MOT-03 REQ-A11Y-03 calm carries nothing: the field fades and nothing scatters or gathers", () => {
    const { store, sent } = scene({ calm: true });
    store.move("/", "/work/coup-online");
    expect(store.getSnapshot().hold).toBe("fade");
    store.move("/work/coup-online", "/");
    expect(store.getSnapshot().hold).toBeNull();
    expect(sent).toEqual([]);
  });

  it("REQ-MOT-03 every move away from home has its own id", () => {
    const { store } = scene();
    store.move("/", "/work");
    store.move("/work", "/");
    store.move("/", "/about");
    expect(store.getSnapshot().id).toBe(2);
    expect(store.getServerSnapshot()).toEqual({ hold: null, id: 0 });
  });

  it("REQ-ENG-07 reset ends the hold, clears its timer and forgets the carry, sending nothing", () => {
    const { store, sent } = scene();
    store.move("/", "/work");
    store.reset();
    expect(store.getSnapshot().hold).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    store.move("/work", "/");
    expect(types(sent)).toEqual(["scatter"]);
  });
});
