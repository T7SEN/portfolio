import { afterEach, describe, expect, it, vi } from "vitest";

import { canSweep, closeSweep, openSweep } from "./menu-sweep";
import { PART } from "./menu-sweep-math";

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
      return { cancel, finished: Promise.resolve() };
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

afterEach(() => {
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
    expect(canSweep(content)).toBe(typeof Path2D === "function");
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
