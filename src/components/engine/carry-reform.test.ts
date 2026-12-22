import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CARRY_SCATTER_MS } from "@/engine/story";
import type { CarryMove } from "@/engine/types";
import {
  CARRY_AWAIT_MS,
  CARRY_MARGIN_MS,
  CARRY_REVEAL_FROM_MS,
  CARRY_REVEAL_MS,
  createCarryStore,
} from "@/lib/carry";

import * as measure from "./carry-measure";
import {
  measurePicture,
  measureTarget,
  measureTitle,
  PICTURE_MIN_PX,
  toStage,
} from "./carry-measure";
import {
  loadMeasure,
  type ReformOptions,
  type ReformView,
  watchReform,
} from "./carry-reform";

const WIDTH = 1280;
const HEIGHT = 800;

function box(left: number, top: number, width: number, height: number) {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
  } as DOMRect;
}

/**
 * The title laid out as the browser would: each letter 40 px wide and 70
 * high from (100, 200), and after the letter at wrapAt the rest on the next
 * line, 80 px down. The space at the break has no box, as a collapsed one.
 */
function layout(text: string, { wrapAt = Infinity, top = 200 } = {}) {
  return (index: number): DOMRect | undefined => {
    const char = text.charAt(index);
    const isNext = index > wrapAt;
    if (char === " " && index === wrapAt) return undefined;
    const column = isNext ? index - wrapAt - 1 : index;
    return box(100 + column * 40, top + (isNext ? 80 : 0), 40, 70);
  };
}

type Scene = {
  title: HTMLElement;
  picture: HTMLElement;
  view: ReformView;
  frames: Array<() => void>;
  runFrame(): Promise<void>;
};

/** Lets the measure's code, loaded by a promise, answer. */
async function settle() {
  for (let step = 0; step < 8; step += 1) await Promise.resolve();
}

function scene({
  text = "Coup Online",
  wrapAt = Infinity,
  top = 200,
  picture: pictureBox = box(100, 360, 1080, 600),
  textTransform = "none",
  withTitle = true,
} = {}): Scene {
  document.body.innerHTML = `
    <main>
      <h1 class="font-display"><span data-carry-title="" class="inline-block" style="color: white">${text}</span></h1>
      <figure><div data-carry-picture="" class="rounded-2xl"></div></figure>
    </main>`;
  const title = document.querySelector<HTMLElement>("[data-carry-title]");
  const picture = document.querySelector<HTMLElement>("[data-carry-picture]");
  if (title === null || picture === null) throw new Error("No page");
  if (!withTitle) title.removeAttribute("data-carry-title");
  picture.getBoundingClientRect = () => pictureBox;
  const rectAt = layout(text, { wrapAt, top });
  const frames: Array<() => void> = [];
  const view = {
    innerHeight: HEIGHT,
    getComputedStyle: () =>
      ({
        fontWeight: "700",
        fontSize: "64px",
        fontFamily: "Unbounded, sans-serif",
        textTransform,
      }) as CSSStyleDeclaration,
    document: {
      documentElement: { clientWidth: WIDTH },
      createTreeWalker: document.createTreeWalker.bind(document),
      querySelector: document.querySelector.bind(document),
      createRange() {
        let index = 0;
        return {
          setStart: (_node: Node, at: number) => {
            index = at;
          },
          setEnd: () => undefined,
          getClientRects: () => {
            const rect = rectAt(index);
            return rect === undefined ? [] : [rect];
          },
        };
      },
    },
    requestAnimationFrame: (run: () => void) => frames.push(run),
    cancelAnimationFrame: (handle: number) => {
      frames[handle - 1] = () => undefined;
    },
    setTimeout: (run: () => void, ms: number) => window.setTimeout(run, ms),
    clearTimeout: (handle: number) => window.clearTimeout(handle),
  } as unknown as ReformView;
  return {
    title,
    picture,
    view,
    frames,
    runFrame: async () => {
      frames.shift()?.();
      await settle();
    },
  };
}

/** A carry store waiting for the study page's measure, its moves recorded. */
function awaiting() {
  const sent: Array<CarryMove | null> = [];
  const snapshot = { tier: 1 as const, reason: null, ready: true };
  const store = createCarryStore({
    request: {
      check: () => ({ played: true }),
      send: (move) => {
        sent.push(move);
        return { played: true };
      },
      end: () => sent.push(null),
    },
    tier: {
      getSnapshot: () => ({ ...snapshot, particles: null, look: null }),
      subscribe: () => () => undefined,
    },
    calm: {
      getSnapshot: () => ({ calm: false, system: false, chosen: false }),
      subscribe: () => () => undefined,
    },
  });
  store.move("/", "/work/coup-online");
  return { store, sent };
}

/** The watch with the measure's code already in hand, as the island has it. */
function watch(
  pathname: string,
  options: Omit<ReformOptions, "load"> & {
    load?: ReformOptions["load"];
  },
) {
  return watchReform(pathname, {
    load: () => Promise.resolve(measure),
    ...options,
  });
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe("the re-form's measure", () => {
  it("REQ-MOT-02 a box on the screen becomes a stage in normalised device coordinates, y up", () => {
    expect(
      toStage({ left: 0, right: WIDTH, top: 0, bottom: HEIGHT }, WIDTH, HEIGHT),
    ).toEqual({ x: 0, y: 0, halfWidth: 1, halfHeight: 1 });
    expect(
      toStage({ left: 0, right: 640, top: 0, bottom: 400 }, WIDTH, HEIGHT),
    ).toEqual({ x: -0.5, y: 0.5, halfWidth: 0.5, halfHeight: 0.5 });
    expect(
      toStage({ left: 960, right: 1280, top: 600, bottom: 800 }, WIDTH, HEIGHT),
    ).toEqual({ x: 0.75, y: -0.75, halfWidth: 0.25, halfHeight: 0.25 });
  });

  it("REQ-MOT-02 the title's line is the box of its letters, with the page's font as the canvas takes it", () => {
    const { title, view } = scene();
    expect(measureTitle(title, view)).toEqual({
      lines: [
        {
          text: "Coup Online",
          stage: toStage(
            { left: 100, right: 100 + 11 * 40, top: 200, bottom: 270 },
            WIDTH,
            HEIGHT,
          ),
        },
      ],
      font: "700 64px Unbounded, sans-serif",
    });
  });

  it("REQ-MOT-02 a title that wraps gives one line per row, each with its own words and box", () => {
    const { title, view } = scene({ wrapAt: 4 });
    expect(measureTitle(title, view)?.lines).toEqual([
      {
        text: "Coup",
        stage: toStage(
          { left: 100, right: 260, top: 200, bottom: 270 },
          WIDTH,
          HEIGHT,
        ),
      },
      {
        text: "Online",
        stage: toStage(
          { left: 100, right: 340, top: 280, bottom: 350 },
          WIDTH,
          HEIGHT,
        ),
      },
    ]);
  });

  it("REQ-MOT-02 only the lines on the first screen count, set as the page shows them; none is null", () => {
    const below = scene({ wrapAt: 4, top: 740 });
    expect(
      measureTitle(below.title, below.view)?.lines.map((line) => line.text),
    ).toEqual(["Coup"]);

    const away = scene({ top: 900 });
    expect(measureTitle(away.title, away.view)).toBeNull();

    const upper = scene({ textTransform: "uppercase" });
    expect(measureTitle(upper.title, upper.view)?.lines[0]?.text).toBe(
      "COUP ONLINE",
    );
  });

  it(`REQ-MOT-02 the picture is sent whole when at least ${PICTURE_MIN_PX} px of it are on the first screen, else not at all`, () => {
    const shown = box(100, HEIGHT - PICTURE_MIN_PX, 1080, 600);
    const { picture, view } = scene({ picture: shown });
    expect(measurePicture(picture, view)).toEqual(
      toStage(shown, WIDTH, HEIGHT),
    );

    const short = scene({
      picture: box(100, HEIGHT - PICTURE_MIN_PX + 1, 1080, 600),
    });
    expect(measurePicture(short.picture, short.view)).toBeNull();

    const above = box(100, -400, 1080, 500);
    const scrolled = scene({ picture: above });
    expect(measurePicture(scrolled.picture, scrolled.view)).toEqual(
      toStage(above, WIDTH, HEIGHT),
    );

    const flat = scene({ picture: box(100, 300, 0, 600) });
    expect(measurePicture(flat.picture, flat.view)).toBeNull();
  });

  it("REQ-MOT-02 the target is the title's lines with the picture where it shows, and nothing without a line", () => {
    const { title, picture, view } = scene();
    expect(measureTarget(title, picture, view)).toEqual({
      title: measureTitle(title, view),
      picture: measurePicture(picture, view),
    });
    expect(measureTarget(title, null, view)?.picture).toBeNull();

    const away = scene({ top: 900 });
    expect(measureTarget(away.title, away.picture, away.view)).toBeNull();
  });
});

describe("the re-form on a study page", () => {
  it("REQ-MOT-02 REQ-PERF-04 the measure's code loads once, by dynamic import, and holds the measure", async () => {
    const first = loadMeasure();
    expect(loadMeasure()).toBe(first);
    expect((await first).measureTarget).toBe(measureTarget);
  });

  it("REQ-MOT-02 measure code that fails to load scatters the field and shows the title again", async () => {
    const { title, view, runFrame } = scene();
    const { store, sent } = awaiting();
    const stop = watch("/work/coup-online", {
      store,
      view,
      load: () => Promise.reject(new Error("chunk failed")),
    });
    expect(title.style.opacity).toBe("0");
    await runFrame();
    expect(sent.map((move) => move?.type)).toEqual(["scatter"]);
    expect(title.style.opacity).toBe("");
    stop();
  });

  it("REQ-MOT-02 the title and picture are hidden before the first frame, measured on it and sent as one re-form", async () => {
    const { title, picture, view, runFrame } = scene();
    const { store, sent } = awaiting();
    const stop = watch("/work/coup-online", { store, view });

    expect(title.style.opacity).toBe("0");
    expect(picture.style.opacity).toBe("0");
    expect(sent).toEqual([]);

    await runFrame();
    expect(sent).toEqual([
      {
        type: "reform",
        title: measureTitle(title, view),
        picture: measurePicture(picture, view),
      },
    ]);
    expect(store.getSnapshot().hold).toBe("reform");
    stop();
  });

  it("REQ-MOT-02 REQ-PERF-03 they fade in as the particles land and end as they began: only their opacity changed, so nothing moved", async () => {
    const { title, picture, view, runFrame } = scene();
    const before = [title, picture].map((element) => ({
      style: element.style.cssText,
      className: element.className,
      attributes: element.getAttributeNames(),
      parent: element.parentElement,
    }));
    const { store } = awaiting();
    const stop = watch("/work/coup-online", { store, view });
    await runFrame();

    vi.advanceTimersByTime(CARRY_REVEAL_FROM_MS - 1);
    expect(title.style.opacity).toBe("0");
    vi.advanceTimersByTime(1);
    for (const element of [title, picture]) {
      expect(element.style.transition).toBe(
        `opacity ${CARRY_REVEAL_MS}ms ease-out`,
      );
      expect(element.style.opacity).toBe("");
    }

    vi.advanceTimersByTime(CARRY_REVEAL_MS + CARRY_MARGIN_MS);
    const after = [title, picture].map((element) => ({
      style: element.style.cssText,
      className: element.className,
      attributes: element.getAttributeNames(),
      parent: element.parentElement,
    }));
    expect(after).toEqual(before);
    expect(title.getAttribute("aria-hidden")).toBeNull();
    stop();
  });

  it("REQ-MOT-02 a picture below the first screen re-forms the title alone, and the picture fades back at once", async () => {
    const { title, picture, view, runFrame } = scene({
      picture: box(100, HEIGHT - 40, 1080, 600),
    });
    const { store, sent } = awaiting();
    const stop = watch("/work/coup-online", { store, view });
    await runFrame();

    expect(sent).toEqual([
      { type: "reform", title: measureTitle(title, view), picture: null },
    ]);
    expect(picture.style.opacity).toBe("");
    expect(picture.style.transition).toBe(
      `opacity ${CARRY_REVEAL_MS}ms ease-out`,
    );
    expect(title.style.opacity).toBe("0");
    stop();
  });

  it("REQ-MOT-02 REQ-ENG-07 in a hidden tab no frame comes: at the wait's limit the field scatters and the title fades back", async () => {
    const { title, picture, view } = scene();
    const { store, sent } = awaiting();
    const stop = watch("/work/coup-online", { store, view });

    vi.advanceTimersByTime(CARRY_AWAIT_MS);
    expect(sent.map((move) => move?.type)).toEqual(["scatter"]);
    expect(title.style.opacity).toBe("");
    expect(picture.style.opacity).toBe("");
    vi.advanceTimersByTime(CARRY_REVEAL_MS + CARRY_MARGIN_MS);
    expect(title.getAttribute("style")).toBe("color: white;");
    stop();
  });

  it("REQ-MOT-02 a refused re-form shows the title again, and a title with no line on screen scatters the field", async () => {
    const refused = scene();
    const { store } = awaiting();
    const reform = vi.spyOn(store, "reform").mockReturnValue(false);
    const stop = watch("/work/coup-online", {
      store,
      view: refused.view,
    });
    await refused.runFrame();
    expect(reform).toHaveBeenCalledTimes(1);
    expect(refused.title.style.opacity).toBe("");
    stop();

    const away = scene({ top: 900 });
    const second = awaiting();
    const stopAway = watch("/work/coup-online", {
      store: second.store,
      view: away.view,
    });
    await away.runFrame();
    expect(second.sent.map((move) => move?.type)).toEqual(["scatter"]);
    expect(away.title.style.opacity).toBe("");
    stopAway();
  });

  it("REQ-MOT-02 a page with no title to land in scatters the field and hides nothing", async () => {
    const { picture, view, frames } = scene({ withTitle: false });
    const { store, sent } = awaiting();
    const stop = watch("/work/coup-online", { store, view });
    expect(sent.map((move) => move?.type)).toEqual(["scatter"]);
    expect(picture.style.opacity).toBe("");
    expect(frames).toHaveLength(0);
    stop();
  });

  it("REQ-MOT-02 REQ-ENG-07 an answer given while the wait is announced leaves one timer, the scatter's, which ends the hold", async () => {
    const { view } = scene({ withTitle: false });
    const { store, sent } = awaiting();
    store.reset();
    const stop = watch("/work/coup-online", { store, view });

    store.move("/", "/work/coup-online");
    expect(sent.map((move) => move?.type)).toEqual(["scatter"]);
    expect(store.getSnapshot().hold).toBe("scatter");
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(CARRY_SCATTER_MS + CARRY_MARGIN_MS);
    expect(store.getSnapshot().hold).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    stop();
  });

  it("REQ-MOT-03 REQ-ENG-07 a move away shows them at once and leaves no frame, timer or listener behind", async () => {
    const { title, picture, view, runFrame, frames } = scene();
    const { store } = awaiting();
    const stop = watch("/work/coup-online", { store, view });
    await runFrame();
    stop();

    expect(title.style.cssText).toBe("color: white;");
    expect(picture.style.cssText).toBe("");
    // Only the store's own hold timer is left; nothing of the page's.
    expect(vi.getTimerCount()).toBe(1);
    store.reset();
    expect(vi.getTimerCount()).toBe(0);
    // A listener left behind would have faded the title back on the reset.
    expect(title.style.transition).toBe("");
    expect(frames).toHaveLength(0);
  });

  it("REQ-MOT-02 a stop before the first frame cancels the measure", async () => {
    const { title, view, frames } = scene();
    const { store, sent } = awaiting();
    const stop = watch("/work/coup-online", { store, view });
    stop();
    frames.forEach((run) => run());
    expect(sent).toEqual([]);
    expect(title.getAttribute("style")).toBe("color: white;");
  });

  it("REQ-MOT-02 nothing is hidden on a page that is not a study, or when no re-form is awaited", async () => {
    const { title, view } = scene();
    const { store } = awaiting();
    const off = watch("/work", { store, view });
    expect(title.style.opacity).toBe("");
    off();

    const idle = createCarryStore();
    const stop = watch("/work/coup-online", { store: idle, view });
    expect(title.style.opacity).toBe("");
    stop();
  });

  it("REQ-MOT-02 a re-form awaited after the island has started is answered once", async () => {
    const { title, view, runFrame } = scene();
    const { store, sent } = awaiting();
    store.reset();
    const stop = watch("/work/coup-online", { store, view });
    expect(title.style.opacity).toBe("");

    store.move("/", "/work/coup-online");
    expect(title.style.opacity).toBe("0");
    await runFrame();
    expect(sent.map((move) => move?.type)).toEqual(["reform"]);
    stop();
  });
});
