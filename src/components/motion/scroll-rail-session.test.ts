import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SLIDE_MOVED } from "@/components/home/pass-slide";
import type { Overlay } from "@/lib/overlay-store";

import { startScrollRail, type ScrollRail } from "./scroll-rail-session";

// jsdom lays nothing out, so each element's place comes from its test
// attributes: data-top and data-height in CSS px, and the screen's from
// these numbers.
const VIEW = 900;
const PAGE_HEIGHT = 9_000;
const TRACK = 768;
// Under the bar on a wide screen, as globals.css sets it.
const TRACK_TOP = 104;

let frames: FrameRequestCallback[] = [];
let scrollY = 0;
let rail: ScrollRail | null = null;
let overlay: Overlay = null;
const overlayListeners = new Set<() => void>();
const overlayStore = {
  getSnapshot: () => overlay,
  subscribe(listener: () => void) {
    overlayListeners.add(listener);
    return () => overlayListeners.delete(listener);
  },
};
const goTo = vi.fn(() => true);
const scrollTo = vi.fn((options: ScrollToOptions) => {
  scrollY = options.top ?? 0;
});

function number(element: Element, name: string): number {
  return Number(element.getAttribute(name) ?? 0);
}

function layOut() {
  const proto = HTMLElement.prototype;
  vi.spyOn(proto, "offsetTop", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return number(this, "data-top");
  });
  vi.spyOn(proto, "offsetHeight", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return number(this, "data-height");
  });
  vi.spyOn(proto, "offsetParent", "get").mockReturnValue(null);
  vi.spyOn(Element.prototype, "clientHeight", "get").mockImplementation(
    function (this: Element) {
      if (this === document.documentElement) return VIEW;
      if (this.getAttribute("data-rail-piece") === "track") return TRACK;
      return 0;
    },
  );
  vi.spyOn(Element.prototype, "scrollHeight", "get").mockImplementation(
    function (this: Element) {
      return this === document.documentElement ? PAGE_HEIGHT : 0;
    },
  );
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(1_440);
  vi.spyOn(Element.prototype, "getClientRects").mockImplementation(function (
    this: Element,
  ) {
    return (this.hasAttribute("data-gone")
      ? []
      : [{}]) as unknown as DOMRectList;
  });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    function (this: Element) {
      const top =
        this.getAttribute("data-rail-piece") === "track" ? TRACK_TOP : 0;
      return { top, bottom: top + TRACK, left: 0, right: 0 } as DOMRect;
    },
  );
}

function scrollTo_(y: number) {
  scrollY = y;
  window.dispatchEvent(new Event("scroll"));
  flush();
}

function flush() {
  const pending = frames;
  frames = [];
  for (const run of pending) run(0);
}

function pointer(
  target: EventTarget,
  type: string,
  init: MouseEventInit = {},
): void {
  const event = new MouseEvent(type, { bubbles: true, ...init });
  Object.defineProperty(event, "pointerId", { value: 1 });
  target.dispatchEvent(event);
}

function section(
  attrs: Record<string, string | number>,
  tag = "section",
): HTMLElement {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    element.setAttribute(name, String(value));
  }
  document.body.append(element);
  return element;
}

function start() {
  rail = startScrollRail({ doc: document, overlay: overlayStore, goTo });
  flush();
  return document.querySelector<HTMLElement>('[data-part="scroll-rail"]');
}

const labelsOf = (host: HTMLElement | null) =>
  [...(host?.querySelectorAll('[data-rail-piece="label"]') ?? [])].map(
    (label) => ({
      name: label.textContent,
      on: label.hasAttribute("data-on"),
    }),
  );

beforeEach(() => {
  layOut();
  scrollY = 0;
  overlay = null;
  frames = [];
  Object.defineProperty(window, "scrollY", {
    configurable: true,
    get: () => scrollY,
  });
  vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => {
    frames.push(run);
    return frames.length;
  });
  vi.stubGlobal("cancelAnimationFrame", () => undefined);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
  Element.prototype.setPointerCapture = () => undefined;
});

afterEach(() => {
  rail?.stop();
  rail = null;
  document.body.replaceChildren();
  overlayListeners.clear();
  goTo.mockClear();
  scrollTo.mockClear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("scroll rail session", () => {
  it("REQ-MOT-08 draws one decorative rail into body, and stop takes it and its listeners away", () => {
    const host = start();
    expect(host).not.toBeNull();
    expect(host?.getAttribute("aria-hidden")).toBe("true");
    expect(host?.querySelectorAll("[data-rail-piece]")).toHaveLength(
      4 + 5, // track, marks, thumb, cards, and the five cards
    );
    expect(host?.querySelector("a, button, [tabindex]")).toBeNull();
    pointer(document.body, "pointermove", { clientX: 1_430, clientY: 400 });
    expect(host?.hasAttribute("data-hover")).toBe(true);

    rail?.stop();
    rail = null;
    expect(document.querySelector('[data-part="scroll-rail"]')).toBeNull();
    expect(overlayListeners.size).toBe(0);
    // Each event it listened to, with no frame run in between, so a
    // listener left behind shows as a frame asked for or a changed rail.
    scrollY = 2_000;
    window.dispatchEvent(new Event("scroll"));
    expect(frames, "scroll").toHaveLength(0);
    window.dispatchEvent(new Event(SLIDE_MOVED));
    expect(frames, "a slide's move").toHaveLength(0);
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(VIEW);
    window.dispatchEvent(new Event("resize"));
    expect(host?.hasAttribute("data-empty"), "resize").toBe(false);
    pointer(document.documentElement, "pointerleave");
    expect(host?.hasAttribute("data-hover"), "the pointer out").toBe(true);
    pointer(document.body, "pointermove", { clientX: 700, clientY: 400 });
    expect(host?.hasAttribute("data-hover"), "the pointer away").toBe(true);
  });

  it("REQ-MOT-08 marks every named part in page order, lights the one in view and a name goes to its part", () => {
    section({ id: "late", "data-rail-part": "Late", "data-top": 6_000 });
    section({ id: "first", "data-rail-part": "First", "data-top": 1_000 });
    section({ id: "mid", "data-rail-part": "Middle", "data-top": 3_000 });
    section({ id: "", "data-rail-part": "No id", "data-top": 4_000 });
    section({ id: "gone", "data-rail-part": "Gone", "data-gone": "" });
    const host = start();
    expect(labelsOf(host)).toEqual([
      { name: "First", on: false },
      { name: "Middle", on: false },
      { name: "Late", on: false },
    ]);
    scrollTo_(1_000 - VIEW / 2);
    expect(labelsOf(host).map((label) => label.on)).toEqual([
      true,
      false,
      false,
    ]);
    scrollTo_(3_100 - VIEW / 2);
    expect(labelsOf(host).map((label) => label.on)).toEqual([
      false,
      true,
      false,
    ]);
    host
      ?.querySelectorAll<HTMLElement>('[data-rail-piece="label"]')[2]
      ?.click();
    expect(goTo).toHaveBeenCalledWith("late");
  });

  it("REQ-MOT-08 the thumb follows the scroll from the track's top to its foot", () => {
    const host = start();
    const thumb = host?.querySelector<HTMLElement>('[data-rail-piece="thumb"]');
    expect(thumb?.style.transform).toBe("translateY(0px)");
    expect(thumb?.style.height).toBe(`${(TRACK * VIEW) / PAGE_HEIGHT}px`);
    scrollTo_(PAGE_HEIGHT - VIEW);
    const top = parseFloat(thumb?.style.transform.slice(11) ?? "0");
    expect(top + (TRACK * VIEW) / PAGE_HEIGHT).toBeCloseTo(TRACK);
  });

  it("REQ-MOT-08 its tone follows the part: the glow over the field, dark over a light picture, the paper colour on reading parts", () => {
    section({ "data-rail-tone": "field", "data-top": 0, "data-height": 4_000 });
    section(
      { "data-rail-light": "", "data-top": 5_000, "data-height": 600 },
      "figure",
    );
    const host = start();
    expect(host?.getAttribute("data-tone")).toBe("field");
    scrollTo_(5_300 - VIEW / 2);
    expect(host?.getAttribute("data-tone")).toBe("light");
    scrollTo_(7_000);
    expect(host?.getAttribute("data-tone")).toBe("read");
  });

  it("REQ-MOT-08 a held screen hides it while it fills the screen, but never under a drag", () => {
    section({ "data-rail-hold": "", "data-top": 1_000, "data-height": 2_400 });
    const host = start();
    expect(host?.hasAttribute("data-held")).toBe(false);
    scrollTo_(1_500);
    expect(host?.hasAttribute("data-held")).toBe(true);
    if (host) {
      pointer(host, "pointerdown", { button: 0, clientY: 300 });
    }
    flush();
    expect(host?.hasAttribute("data-drag")).toBe(true);
    expect(host?.hasAttribute("data-held")).toBe(false);
    if (host) pointer(host, "pointerup");
    flush();
    expect(host?.hasAttribute("data-drag")).toBe(false);
  });

  it("REQ-MOT-08 while the making-of holds its row it shows five cards, the middle one lit", () => {
    section({
      "data-part": "pass-stretch",
      "data-top": 4_000,
      "data-height": 4_000,
    });
    const ticks = section(
      { "data-part": "pass-rail", "data-middle": 2 },
      "div",
    );
    const host = start();
    expect(host?.hasAttribute("data-cards")).toBe(false);
    scrollTo_(5_000);
    expect(host?.hasAttribute("data-cards")).toBe(true);
    const lit = () =>
      [...(host?.querySelectorAll('[data-rail-piece="card"]') ?? [])].map(
        (card) => card.hasAttribute("data-on"),
      );
    expect(lit()).toEqual([false, false, true, false, false]);
    ticks.setAttribute("data-middle", "3");
    window.dispatchEvent(new Event(SLIDE_MOVED));
    flush();
    expect(lit()).toEqual([false, false, false, true, false]);
  });

  it("REQ-MOT-08 a press on the track takes the page there and a drag carries it, natively", () => {
    const host = start();
    if (host === null) throw new Error("no rail");
    const thumb = (TRACK * VIEW) / PAGE_HEIGHT;
    const room = TRACK - thumb;
    // A press at the track's middle centres the thumb there.
    pointer(host, "pointerdown", {
      button: 0,
      clientY: TRACK_TOP + TRACK / 2,
    });
    expect(scrollTo).toHaveBeenLastCalledWith({
      top: ((TRACK / 2 - thumb / 2) / room) * (PAGE_HEIGHT - VIEW),
      behavior: "instant",
    });
    pointer(host, "pointermove", { clientY: TRACK_TOP + TRACK });
    expect(scrollTo).toHaveBeenLastCalledWith({
      top: PAGE_HEIGHT - VIEW,
      behavior: "instant",
    });
    pointer(host, "pointerup");
    scrollTo.mockClear();
    pointer(host, "pointerdown", { button: 2, clientY: TRACK_TOP });
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("REQ-MOT-08 the pointer near the inline end brings it up with its names", () => {
    const host = start();
    pointer(document.body, "pointermove", { clientX: 1_430, clientY: 400 });
    expect(host?.hasAttribute("data-hover")).toBe(true);
    expect(host?.hasAttribute("data-shown")).toBe(true);
    pointer(document.body, "pointermove", { clientX: 700, clientY: 400 });
    expect(host?.hasAttribute("data-hover")).toBe(false);
    // Over the bar, down to its foot, it stays at rest.
    for (const clientY of [40, TRACK_TOP - 5]) {
      pointer(document.body, "pointermove", { clientX: 1_430, clientY });
      expect(host?.hasAttribute("data-hover"), `${clientY} px`).toBe(false);
    }
  });

  it("REQ-MOT-08 a hidden rail shows and enables no name: over a held screen, under an overlay and on a page that fits the screen", () => {
    section({ "data-rail-hold": "", "data-top": 1_000, "data-height": 2_400 });
    const host = start();
    const isHovered = () => host?.hasAttribute("data-hover");
    scrollTo_(1_500);
    expect(host?.hasAttribute("data-held")).toBe(true);
    pointer(document.body, "pointermove", { clientX: 1_430, clientY: 400 });
    expect(isHovered(), "the pointer comes near a held rail").toBe(false);
    // The rail comes back under a pointer that never moved, and goes again.
    scrollTo_(5_000);
    expect(isHovered(), "past the held screen").toBe(true);
    scrollTo_(1_500);
    expect(isHovered(), "back over the held screen").toBe(false);
    scrollTo_(5_000);

    overlay = "menu";
    for (const listener of overlayListeners) listener();
    pointer(document.body, "pointermove", { clientX: 1_431, clientY: 400 });
    expect(isHovered(), "under the menu").toBe(false);
    overlay = null;
    for (const listener of overlayListeners) listener();
    pointer(document.body, "pointermove", { clientX: 700, clientY: 400 });
    pointer(document.body, "pointermove", { clientX: 1_430, clientY: 400 });
    expect(isHovered(), "the menu closed").toBe(true);

    vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(VIEW);
    rail?.measure();
    expect(isHovered(), "a page that fits the screen").toBe(false);
  });

  it("REQ-MOT-08 it hides while the menu or the palette is open, and on a page that fits the screen", () => {
    const host = start();
    overlay = "menu";
    for (const listener of overlayListeners) listener();
    expect(host?.hasAttribute("data-off")).toBe(true);
    overlay = null;
    for (const listener of overlayListeners) listener();
    expect(host?.hasAttribute("data-off")).toBe(false);
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(VIEW);
    rail?.measure();
    expect(host?.hasAttribute("data-empty")).toBe(true);
  });

  it("REQ-MOT-08 a rail that fails part way leaves nothing on the page before the failure is passed on", () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor() {
          throw new Error("no observer");
        }
      },
    );
    expect(() => startScrollRail({ overlay: overlayStore })).toThrow(
      "no observer",
    );
    expect(document.querySelector('[data-part="scroll-rail"]')).toBeNull();
    expect(overlayListeners.size).toBe(0);
  });
});
