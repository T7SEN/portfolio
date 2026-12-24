import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { watchKeyboardRoom } from "./keyboard-room";

/** A visual viewport the test sets and moves. */
function fakeViewport(height: number) {
  const target = new EventTarget();
  return Object.assign(target, {
    height,
    offsetTop: 0,
    scale: 1,
    set(next: { height?: number; offsetTop?: number; scale?: number }) {
      Object.assign(target, next);
      target.dispatchEvent(new Event("resize"));
    },
  });
}

let viewport: ReturnType<typeof fakeViewport>;
let panel: HTMLElement;

beforeEach(() => {
  viewport = fakeViewport(800);
  vi.stubGlobal("visualViewport", viewport);
  panel = document.createElement("div");
  document.body.append(panel);
});

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const room = () => panel.style.getPropertyValue("--keyboard-room");
const shift = () => panel.style.getPropertyValue("--keyboard-shift");

describe("watchKeyboardRoom", () => {
  it("REQ-NAV-04 the palette gets the height above the keyboard, and the whole screen back as it closes", () => {
    watchKeyboardRoom(panel);
    expect([room(), shift()]).toEqual(["800px", "0px"]);

    viewport.set({ height: 500 });
    expect(room()).toBe("500px");
    expect(panel.hasAttribute("data-short")).toBe(false);
    // A phone held sideways: the hints give their line to the rows.
    viewport.set({ height: 180 });
    expect(panel.hasAttribute("data-short")).toBe(true);

    viewport.set({ height: 800 });
    expect(room()).toBe("800px");
    expect(panel.hasAttribute("data-short")).toBe(false);
  });

  it("REQ-NAV-04 the panel follows a page the browser has pushed up under the keyboard, also when that comes as a scroll", () => {
    watchKeyboardRoom(panel);
    viewport.set({ height: 500, offsetTop: 120 });
    expect(shift()).toBe("120px");
    viewport.offsetTop = 60;
    viewport.dispatchEvent(new Event("scroll"));
    expect(shift()).toBe("60px");
    // The page bouncing at its top never lifts the panel off the screen.
    viewport.set({ offsetTop: -30 });
    expect(shift()).toBe("0px");
  });

  it("REQ-NAV-04 WCAG 1.4.4 pinched in, the panel keeps its size and place, keyboard or not", () => {
    watchKeyboardRoom(panel);
    viewport.set({ height: 400, offsetTop: 210, scale: 2 });
    expect([room(), shift()]).toEqual(["800px", "0px"]);
    viewport.set({ height: 250 });
    expect(room()).toBe("500px");
  });

  it("REQ-ENG-07 letting go removes both listeners, and a browser without the API is left alone", () => {
    const release = watchKeyboardRoom(panel);
    release?.();
    viewport.set({ height: 300 });
    viewport.dispatchEvent(new Event("scroll"));
    expect(room()).toBe("800px");

    vi.stubGlobal("visualViewport", undefined);
    expect(watchKeyboardRoom(document.createElement("div"))).toBeUndefined();
    expect(watchKeyboardRoom(null)).toBeUndefined();
  });
});
