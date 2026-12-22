import { afterEach, describe, expect, it, vi } from "vitest";

import { canSweep, closeSweep, openSweep } from "./menu-sweep";
import {
  MENU_CLOSE_HOLD_MS,
  PART,
  SWEEP_CLOSE_MIN_MS,
  SWEEP_OPEN_MS,
} from "./menu-sweep-math";

type Played = {
  element: Element;
  frames: Keyframe[];
  options: KeyframeAnimationOptions;
  cancel: ReturnType<typeof vi.fn>;
};

function stubAnimate() {
  const played: Played[] = [];
  Object.defineProperty(Element.prototype, "animate", {
    configurable: true,
    value(
      this: Element,
      frames: Keyframe[],
      options: KeyframeAnimationOptions,
    ) {
      const cancel = vi.fn();
      played.push({ element: this, frames, options, cancel });
      return {
        cancel,
        pause: () => undefined,
        currentTime: 0,
        finished: Promise.resolve(),
      };
    },
  });
  return played;
}

/** The menu's parts as menu-dialog.tsx marks them, with no canvas. */
function menu() {
  const content = document.createElement("div");
  content.innerHTML = `
    <div data-sweep-part="bar"><a href="/">home</a></div>
    <ul><li data-sweep-part="bar"><button data-part="menu-close"><svg><path d=""></path></svg></button></li></ul>
    <div data-sweep-part="part">label</div>
    <div data-part="menu-rule-top"></div>
    <ol><li data-sweep-part="row"><a href="/work/archelab">row</a><span data-part="menu-rule"></span></li></ol>
  `;
  document.body.append(content);
  return content;
}

/**
 * A canvas that draws: every frame's furthest dot from the control, which
 * jsdom places at 0, 0. Frames run by hand, 20 ms apart.
 */
function stubCanvas() {
  const reaches: number[] = [];
  let reach = 0;
  class Path {
    rect(x: number, y: number) {
      reach = Math.max(reach, Math.hypot(x, y));
    }
    moveTo() {}
    arc(x: number, y: number) {
      reach = Math.max(reach, Math.hypot(x, y));
    }
  }
  vi.stubGlobal("Path2D", Path);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    setTransform: () => undefined,
    clearRect: () => {
      reach = 0;
      reaches.push(0);
    },
    fill: () => {
      reaches[reaches.length - 1] = reach;
    },
  } as unknown as CanvasRenderingContext2D);
  let now = 0;
  let waiting: Array<() => void> = [];
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("requestAnimationFrame", (run: () => void) =>
    waiting.push(run),
  );
  vi.stubGlobal("cancelAnimationFrame", (id: number) => {
    waiting[id - 1] = () => undefined;
  });
  return {
    reaches,
    draw(ms: number) {
      for (let at = 0; at <= ms; at += 20) {
        const due = waiting;
        waiting = [];
        for (const run of due) run();
        now += 20;
      }
    },
  };
}

function drawnMenu() {
  const content = menu();
  const canvas = document.createElement("canvas");
  canvas.setAttribute("data-part", "menu-sweep");
  content.append(canvas);
  return content;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(Element.prototype, "animate");
  document.body.replaceChildren();
});

describe("menu-sweep", () => {
  it("REQ-MOT-07 needs the Web Animations API, frames and Path2D to draw", () => {
    const content = menu();
    expect(canSweep(null)).toBe(false);
    // jsdom has no Element.animate and no Path2D.
    expect(canSweep(content)).toBe(false);
    stubAnimate();
    expect(canSweep(content)).toBe(false);
    vi.stubGlobal("Path2D", class {});
    expect(canSweep(content)).toBe(true);
  });

  it("REQ-MOT-07 the dots grow from the control over the screen, then the menu's own black is back and every part at rest", () => {
    stubAnimate();
    const canvas = stubCanvas();
    const content = drawnMenu();
    const settled = vi.fn();
    openSweep(content, null, settled);
    expect(content.getAttribute("data-sweep")).toBe("open");

    canvas.draw(SWEEP_OPEN_MS / 2);
    const half = canvas.reaches.at(-1) ?? 0;
    expect(half).toBeGreaterThan(0);
    expect(half).toBeLessThan(Math.hypot(innerWidth, innerHeight));
    for (let index = 1; index < canvas.reaches.length; index += 1) {
      expect(canvas.reaches[index]).toBeGreaterThanOrEqual(
        canvas.reaches[index - 1] ?? 0,
      );
    }
    expect(settled).not.toHaveBeenCalled();

    canvas.draw(3000);
    expect(settled).toHaveBeenCalledTimes(1);
    expect(content.hasAttribute("data-sweep")).toBe(false);
    expect(content.querySelector("canvas")?.hidden).toBe(true);
  });

  it("REQ-MOT-07 a menu closed while it opens goes back from the front it had reached, at once and in less time, never over a whole black screen", () => {
    stubAnimate();
    const canvas = stubCanvas();
    const content = drawnMenu();
    const open = openSweep(content, null, vi.fn());
    canvas.draw(SWEEP_OPEN_MS / 2);
    const reached = canvas.reaches.at(-1) ?? 0;
    canvas.reaches.length = 0;

    const from = open.interrupt?.();
    expect(from?.isWhole).toBe(false);
    const close = closeSweep(content, null, from ?? null);
    // Drawn in the same frame, no further out than the open had come.
    expect(canvas.reaches).toHaveLength(1);
    expect(content.getAttribute("data-sweep")).toBe("close");
    expect(close.holdMs).toBeLessThan(MENU_CLOSE_HOLD_MS);
    expect(close.holdMs).toBeGreaterThanOrEqual(SWEEP_CLOSE_MIN_MS);
    canvas.draw(close.holdMs);
    // One cell of slack: a dot is drawn from its cell's corner once whole.
    expect(Math.max(...canvas.reaches)).toBeLessThanOrEqual(reached + 20);
    expect(canvas.reaches.at(-1)).toBeLessThan(40);
  });

  it("REQ-MOT-07 a menu at rest closes over the whole hold, its bar with the parts once it has scrolled off the page's", () => {
    const played = stubAnimate();
    stubCanvas();
    const content = drawnMenu();
    expect(closeSweep(content, null).holdMs).toBe(MENU_CLOSE_HOLD_MS);

    played.length = 0;
    const header = document.createElement("header");
    header.innerHTML = '<button data-part="menu-button"></button>';
    document.body.append(header);
    vi.spyOn(
      header.firstElementChild!,
      "getBoundingClientRect",
    ).mockReturnValue(new DOMRect(0, 300, 44, 44));
    closeSweep(content, null);
    const bars = [...content.querySelectorAll('[data-sweep-part="bar"]')];
    for (const bar of bars) {
      expect(played.some((entry) => entry.element === bar)).toBe(true);
    }
  });

  it("REQ-MOT-07 with no canvas to draw on, the open is at rest at once", () => {
    stubAnimate();
    const content = menu();
    const settled = vi.fn();
    const handle = openSweep(content, null, settled);
    expect(settled).toHaveBeenCalledTimes(1);
    expect(content.hasAttribute("data-sweep")).toBe(false);
    expect(() => handle.cancel()).not.toThrow();
  });

  it("REQ-MOT-07 the close fades every part but the bar, which stays on top to the end, and cancel puts the cross back", () => {
    const played = stubAnimate();
    const content = menu();
    const handle = closeSweep(content, null);

    // The bar holds the page bar's place until the menu has gone.
    const bar = [...content.querySelectorAll('[data-sweep-part="bar"]')];
    expect(bar).toHaveLength(2);
    expect(
      played.some((entry) =>
        bar.some(
          (item) => item === entry.element || item.contains(entry.element),
        ),
      ),
    ).toBe(false);
    // The label, the row and the top rule go together.
    expect(played).toHaveLength(3);
    for (const entry of played) {
      expect(entry.options.duration).toBe(PART.fadeOutMs);
      expect(entry.frames.at(-1)?.opacity).toBe(0);
    }

    handle.cancel();
    for (const entry of played) expect(entry.cancel).toHaveBeenCalled();
    expect(content.querySelector("svg path")?.getAttribute("d")).toBe(
      "M6 6L18 18M18 6L6 18",
    );
  });
});
