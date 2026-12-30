import { act } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DRAWN_ATTRIBUTE } from "@/components/story/mark-hold";
import { FACE_CORNERS } from "@/components/story/pass-face";
import { passPosition, passViewer } from "@/content/passes";
import { LIVE_PASSES, PASSES, type PassId } from "@/engine/story";
import type { EngineEvent } from "@/engine/types";
import { calmStore } from "@/lib/calm-store";
import { tierStore } from "@/lib/tier-store";
import { colors, type ColorName } from "@/tokens/colors";
import { contrastRatio } from "@/tokens/contrast";

import { PASS_STILLS } from "./pass-stills";
import { stripPlaces } from "./pass-strips";
import { isPassLive, PassViewer } from "./pass-viewer";

function render() {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(<PassViewer />);
  return host;
}

function classesOf(element: Element | null | undefined) {
  return (element?.getAttribute("class") ?? "").split(/\s+/);
}

function strip(host: ParentNode, pass: PassId) {
  return host.querySelector<HTMLElement>(`[data-pass-strip="${pass}"]`)!;
}

function words(host: ParentNode, pass: PassId) {
  return host.querySelector<HTMLElement>(`[data-pass-words="${pass}"]`)!;
}

function part(host: ParentNode, name: string) {
  return host.querySelector<HTMLElement>(`[data-part="${name}"]`);
}

/** The words a sighted visitor reads: this page of the panel, not hidden. */
function isShown(element: Element | null) {
  return element !== null && !classesOf(element).includes("invisible");
}

describe("the pass viewer in the static HTML", () => {
  it("REQ-ENG-09 REQ-CNT-01 one frame of five strips in the frame's order, and the words of every pass one under the other, all of it read with no script", () => {
    const host = render();
    const frame = host.querySelector("[data-pass-stage]");
    expect(host.querySelectorAll("[data-pass-stage]")).toHaveLength(1);
    const list = frame?.querySelector("ol");
    expect(list?.getAttribute("aria-label")).toBe(passViewer.group);
    expect(
      [...(list?.children ?? [])].map((item) =>
        item.getAttribute("data-pass-strip"),
      ),
    ).toEqual([...PASSES]);

    expect(
      [...host.querySelectorAll("[data-pass-words]")].map((page) =>
        page.getAttribute("data-pass-words"),
      ),
    ).toEqual([...PASSES]);
    for (const pass of PASSES) {
      const page = words(host, pass);
      expect(page.closest("[class~='invisible']")).toBeNull();
      expect(page.querySelector("h3")?.textContent).toBe(
        passViewer.passes[pass].title,
      );
      expect([...page.querySelectorAll("p")].map((p) => p.textContent)).toEqual(
        [passPosition(pass), ...passViewer.passes[pass].body],
      );
    }
    // No word in the frame asks for one of the veil's plates, which would lie
    // dark over the live passes: not one kept for assistive technology either.
    expect(frame?.getAttribute("data-plate")).toBe("none");
    // Nothing to press before a script could answer it.
    expect(host.querySelectorAll("button")).toHaveLength(0);
    expect(part(host, "pass-names")).toBeNull();
  });

  it("REQ-A11Y-05 REQ-CNT-01 each strip says what it shows, and its picture, name and number are decoration", () => {
    const host = render();
    for (const pass of PASSES) {
      const item = strip(host, pass);
      const shows = item.querySelector(".sr-only");
      expect(shows?.textContent).toBe(passViewer.passes[pass].shows);
      expect(shows?.hasAttribute("hidden")).toBe(false);
      expect(shows?.closest('[aria-hidden="true"]')).toBeNull();
      const image = item.querySelector("img");
      expect(image?.getAttribute("alt")).toBe("");
      expect(image?.closest('[aria-hidden="true"]')).not.toBeNull();
    }
  });

  it("REQ-ENG-09 REQ-PERF-05 each strip has its pass's picture, asked for lazily, over its own ground and name", () => {
    const host = render();
    for (const pass of PASSES) {
      const cover = part(strip(host, pass), "pass-cover");
      expect(classesOf(cover)).toContain("bg-surface");
      expect(cover?.textContent).toBe(passViewer.passes[pass].title);
      const image = cover?.querySelector("img");
      expect(image?.getAttribute("src")).toBe(PASS_STILLS[pass]);
      expect(image?.getAttribute("loading")).toBe("lazy");
      // Shown as the browser paints it: no script is there to wait for.
      expect(classesOf(image)).not.toContain("opacity-0");
    }
  });

  it("REQ-ENG-09 each face holds four empty corner marks, placed by reading direction, for the field to read", () => {
    const host = render();
    const places: Record<string, string[]> = {
      "top-start": ["top-0", "start-0"],
      "top-end": ["top-0", "end-0"],
      "bottom-end": ["bottom-0", "end-0"],
      "bottom-start": ["bottom-0", "start-0"],
    };
    for (const pass of PASSES) {
      const face = host.querySelector(`[data-pass-face="${pass}"]`);
      const marks = [...(face?.querySelectorAll("[data-corner]") ?? [])];
      expect(marks.map((mark) => mark.getAttribute("data-corner"))).toEqual([
        ...FACE_CORNERS,
      ]);
      for (const mark of marks) {
        expect(mark.childNodes).toHaveLength(0);
        expect(classesOf(mark)).toEqual(
          expect.arrayContaining([
            "absolute",
            "size-0",
            ...(places[mark.getAttribute("data-corner") ?? ""] ?? []),
          ]),
        );
      }
    }
  });

  it("REQ-I18N-01 the viewer uses logical properties only", () => {
    const classes = render().innerHTML;
    expect(classes).not.toMatch(
      /[\s":](?:-?m[lr]|p[lr]|left|right|border-[lr]|rounded-[lr]|text-left|text-right)-/,
    );
  });

  it("REQ-ENG-09 the frame is square and sized to the screen under the chapter's heading, so the field can hold the mark in all of it", () => {
    const viewer = render().querySelector("[data-pass-viewer]");
    expect(viewer?.getAttribute("class")).toContain(
      "[--pass-frame:clamp(20rem,calc(100svh-19rem),35rem)]",
    );
    expect(classesOf(viewer?.querySelector("[data-pass-stage]"))).toEqual(
      expect.arrayContaining([
        "aspect-square",
        "w-full",
        "max-w-(--pass-frame)",
        "overflow-hidden",
      ]),
    );
  });
});

describe("live or still", () => {
  const drawn = (tier: 1 | 2 | 3, look: "halftone" | "soft" | null) => ({
    tier,
    ready: true,
    look,
  });

  it("REQ-ENG-09 a strip is live only on a drawn tier 1 or 2 halftone field, for a pass its tier draws", () => {
    for (const pass of PASSES) {
      expect(isPassLive(pass, drawn(1, "halftone"), false)).toBe(true);
      expect(isPassLive(pass, drawn(2, "halftone"), false)).toBe(
        LIVE_PASSES[2].includes(pass),
      );
      expect(isPassLive(pass, drawn(3, null), false)).toBe(false);
      expect(isPassLive(pass, drawn(1, "soft"), false)).toBe(false);
      expect(
        isPassLive(pass, { tier: 1, ready: false, look: null }, false),
      ).toBe(false);
      expect(
        isPassLive(pass, { tier: null, ready: false, look: null }, false),
      ).toBe(false);
    }
  });

  it("REQ-A11Y-03 REQ-A11Y-04 in calm mode no strip is live on any tier", () => {
    for (const pass of PASSES) {
      expect(isPassLive(pass, drawn(1, "halftone"), true)).toBe(false);
      expect(isPassLive(pass, drawn(2, "halftone"), true)).toBe(false);
    }
  });
});

describe("the pass viewer, running", () => {
  class FakeObserver {
    static made: FakeObserver[] = [];
    readonly observe = vi.fn<(target: Element) => void>();
    readonly disconnect = vi.fn<() => void>();
    constructor(
      readonly callback: (entries: { isIntersecting: boolean }[]) => void,
      readonly options?: IntersectionObserverInit,
    ) {
      FakeObserver.made.push(this);
    }
  }

  let container: HTMLDivElement;
  let root: Root | null = null;

  async function mount() {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => {
      root?.render(<PassViewer />);
    });
  }

  async function report(event: EngineEvent) {
    await act(async () => {
      tierStore.apply(event);
    });
  }

  async function ready(tier: 1 | 2, look: "halftone" | "soft" = "halftone") {
    await report({
      type: "tierChosen",
      tier,
      reason: tier === 1 ? "probe-pass" : "no-webgpu",
    });
    await report({ type: "ready", tier, particles: 250_000, look });
  }

  function stripButton(pass: PassId) {
    return strip(container, pass).querySelector("button")!;
  }

  function nameButton(pass: PassId) {
    return container.querySelector<HTMLButtonElement>(
      `[data-pass-name="${pass}"]`,
    )!;
  }

  async function press(element: HTMLElement) {
    await act(async () => {
      element.focus();
      element.click();
    });
  }

  function openStrips() {
    return PASSES.filter(
      (pass) => stripButton(pass).getAttribute("aria-expanded") === "true",
    );
  }

  function liveStrips() {
    return PASSES.filter((pass) =>
      strip(container, pass).hasAttribute("data-live"),
    );
  }

  function placeOf(pass: PassId) {
    const { style } = strip(container, pass);
    return {
      at: style.getPropertyValue("--at"),
      width: style.getPropertyValue("--wide"),
    };
  }

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    FakeObserver.made = [];
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    tierStore.reset();
    calmStore.setChosen(false);
  });

  afterEach(async () => {
    await act(async () => {
      root?.unmount();
    });
    root = null;
    document.body.replaceChildren();
    tierStore.reset();
    calmStore.setChosen(false);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("REQ-CNT-01 the static HTML is taken over with no mismatch, and then lists the five passes by name in place of their words", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    container = document.createElement("div");
    container.innerHTML = renderToString(<PassViewer />);
    document.body.append(container);
    await act(async () => {
      root = hydrateRoot(container, <PassViewer />);
    });
    expect(errors).not.toHaveBeenCalled();

    const names = part(container, "pass-names");
    expect(isShown(names)).toBe(true);
    expect(names?.querySelector("p")?.textContent).toBe(passViewer.all.label);
    expect(names?.querySelector("h3")?.textContent).toBe(passViewer.all.title);
    expect(
      [...(names?.querySelectorAll("button") ?? [])].map(
        (button) => button.textContent,
      ),
    ).toEqual(
      PASSES.map((pass, i) => `0${i + 1}${passViewer.passes[pass].title}`),
    );
    for (const pass of PASSES) {
      expect(isShown(words(container, pass))).toBe(false);
    }
  });

  it("REQ-ENG-09 REQ-A11Y-02 a strip is a button named by its place and pass: a press opens it wide with its words, another opens the next in its place, the same again closes it", async () => {
    await mount();
    expect(openStrips()).toEqual([]);
    expect(PASSES.map(placeOf)).toEqual(stripPlaces(null));

    await press(stripButton("density"));
    expect(openStrips()).toEqual(["density"]);
    expect(PASSES.map(placeOf)).toEqual(stripPlaces(2));
    expect(isShown(words(container, "density"))).toBe(true);
    expect(isShown(part(container, "pass-names"))).toBe(false);
    expect(document.activeElement).toBe(stripButton("density"));

    await press(stripButton("final"));
    expect(openStrips()).toEqual(["final"]);
    expect(isShown(words(container, "density"))).toBe(false);
    expect(isShown(words(container, "final"))).toBe(true);

    await press(stripButton("final"));
    expect(openStrips()).toEqual([]);
    expect(PASSES.map(placeOf)).toEqual(stripPlaces(null));
    expect(isShown(part(container, "pass-names"))).toBe(true);
    expect(document.activeElement).toBe(stripButton("final"));
  });

  it("REQ-A11Y-02 REQ-A11Y-05 every strip's button says its place and name, what it shows and which words it controls", async () => {
    await mount();
    for (const pass of PASSES) {
      const button = stripButton(pass);
      expect(button.getAttribute("aria-label")).toBe(
        `${passPosition(pass)}: ${passViewer.passes[pass].title}`,
      );
      const described = document.getElementById(
        button.getAttribute("aria-describedby") ?? "",
      );
      expect(described?.textContent).toBe(passViewer.passes[pass].shows);
      // Read with its button, and not a second time by itself.
      expect(described?.hidden).toBe(true);
      expect(button.getAttribute("aria-controls")).toBe(
        words(container, pass).id,
      );
      expect(nameButton(pass).getAttribute("aria-controls")).toBe(
        words(container, pass).id,
      );
    }
  });

  it("REQ-A11Y-02 a name in the list opens its strip and focus goes to its words; Show all five closes it and focus goes back to that name", async () => {
    await mount();
    await press(nameButton("glow"));
    expect(openStrips()).toEqual(["glow"]);
    const page = words(container, "glow");
    expect(isShown(page)).toBe(true);
    expect(document.activeElement).toBe(page.querySelector("h3"));

    const back = page.querySelector("button")!;
    expect(back.textContent).toBe(passViewer.back);
    await press(back);
    expect(openStrips()).toEqual([]);
    expect(document.activeElement).toBe(nameButton("glow"));

    // Opened by its strip and closed by the panel: the name of that pass.
    await press(stripButton("velocity"));
    await press(words(container, "velocity").querySelector("button")!);
    expect(document.activeElement).toBe(nameButton("velocity"));
  });

  it("REQ-SCR-02 nothing in the section listens to a wheel, a finger or a scroll key, and opening a strip never scrolls the page", async () => {
    const heard = new Set<string>();
    const add = EventTarget.prototype.addEventListener;
    vi.spyOn(EventTarget.prototype, "addEventListener").mockImplementation(
      function (this: EventTarget, type, listener, options) {
        // React listens on its own root for every event it knows, passive
        // and for its own components: no component here hands it one.
        if (this !== container) heard.add(type);
        return add.call(this, type, listener, options);
      },
    );
    const scrollTo = vi.fn();
    vi.stubGlobal("scrollTo", scrollTo);
    await mount();
    await ready(1);
    await press(stripButton("points"));
    await press(nameButton("glow"));
    for (const type of [
      "wheel",
      "touchstart",
      "touchmove",
      "touchend",
      "keydown",
      "scroll",
      "pointerdown",
      "pointermove",
    ]) {
      expect(heard).not.toContain(type);
    }
    const event = (type: string) =>
      new Event(type, { bubbles: true, cancelable: true });
    for (const type of ["wheel", "touchstart", "touchmove", "keydown"]) {
      expect(stripButton("points").dispatchEvent(event(type)), type).toBe(true);
    }
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("REQ-ENG-09 all five strips are live at once on tier 1; tier 2 keeps velocity's picture, tagged", async () => {
    await mount();
    expect(liveStrips()).toEqual([]);
    await ready(1);
    expect(liveStrips()).toEqual([...PASSES]);
    expect(part(container, "pass-still-tag")).toBeNull();

    await ready(2);
    expect(liveStrips()).toEqual([...LIVE_PASSES[2]]);
    expect(
      part(strip(container, "velocity"), "pass-still-tag")?.textContent,
    ).toBe(passViewer.still.strip);
    // An open strip changes nothing of that.
    await press(stripButton("velocity"));
    expect(liveStrips()).toEqual([...LIVE_PASSES[2]]);
  });

  /** The classes that set how much of a strip's cover is seen on a screen. */
  const coverFades = (pass: PassId) =>
    classesOf(part(strip(container, pass), "pass-cover")).filter((name) =>
      /^(?!print:).*opacity-\d+$/.test(name),
    );

  it("REQ-ENG-08 REQ-ENG-09 REQ-A11Y-04 calm, tier 3, the soft look and a lost device each put every picture back at once, with no fade and nothing waited for", async () => {
    await mount();
    await ready(1);
    act(() => calmStore.setChosen(true));
    expect(liveStrips()).toEqual([]);
    act(() => calmStore.setChosen(false));
    expect(liveStrips()).toEqual([...PASSES]);

    await report({ type: "tierChosen", tier: 3, reason: "device-lost" });
    expect(liveStrips()).toEqual([]);
    await ready(2, "soft");
    expect(liveStrips()).toEqual([]);

    for (const pass of PASSES) {
      expect(coverFades(pass)).toEqual([]);
      // Nor does a fade that was running go on.
      expect(classesOf(part(strip(container, pass), "pass-cover"))).toContain(
        "transition-none",
      );
    }
    expect(part(container, "pass-stills-tag")).not.toBeNull();
  });

  it("REQ-ENG-09 a live strip never shows a picture, whatever the mark is doing; tier 2's velocity shows its own only once the mark has formed", async () => {
    await mount();
    // Before the field has drawn there is nothing else to show.
    for (const pass of PASSES) expect(coverFades(pass)).toEqual([]);
    expect(part(container, "pass-stills-tag")).not.toBeNull();

    await ready(1);
    for (const pass of PASSES) expect(coverFades(pass)).toEqual(["opacity-0"]);
    expect(part(container, "pass-stills-tag")).toBeNull();

    await ready(2);
    for (const pass of LIVE_PASSES[2]) {
      expect(coverFades(pass)).toEqual(["opacity-0"]);
    }
    expect(DRAWN_ATTRIBUTE).toBe("data-drawn");
    expect(coverFades("velocity")).toEqual([
      "opacity-0",
      "group-data-[drawn=in]/viewer:opacity-100",
    ]);
    expect(part(container, "pass-stills-tag")).toBeNull();
  });

  it("REQ-ENG-09 REQ-PERF-05 no picture is asked for until the section is two and a half screens away, and then all five at once", async () => {
    await mount();
    const [observer] = FakeObserver.made;
    expect(observer?.options?.rootMargin).toBe("250% 0px");
    expect(observer?.observe).toHaveBeenCalledWith(
      container.querySelector("[data-pass-stage]"),
    );
    const loading = () =>
      [...container.querySelectorAll("img")].map((image) =>
        image.getAttribute("loading"),
      );
    expect(loading()).toEqual(PASSES.map(() => "lazy"));
    act(() => observer?.callback([{ isIntersecting: false }]));
    expect(loading()).toEqual(PASSES.map(() => "lazy"));
    act(() => observer?.callback([{ isIntersecting: true }]));
    expect(loading()).toEqual(PASSES.map(() => "eager"));
    expect(observer?.disconnect).toHaveBeenCalled();
  });

  describe("a picture's arrival", () => {
    function image(pass: PassId) {
      return strip(container, pass).querySelector("img");
    }

    /** The browser's own state of an image, which jsdom never loads. */
    function setLoaded(target: HTMLImageElement, width: number) {
      Object.defineProperty(target, "naturalWidth", {
        configurable: true,
        value: width,
      });
    }

    beforeEach(() => {
      vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(
        false,
      );
    });

    it("REQ-ENG-09 it is held back while it loads and decodes, over its strip's ground and name, then comes in whole", async () => {
      let decoded = () => {};
      HTMLImageElement.prototype.decode = () =>
        new Promise<void>((resolve) => {
          decoded = resolve;
        });
      try {
        await mount();
        const target = image("glow")!;
        expect(target.dataset.state).toBe("waiting");
        expect(classesOf(target)).toContain("opacity-0");
        setLoaded(target, 640);
        await act(async () => {
          target.dispatchEvent(new Event("load"));
        });
        // Loaded, not decoded: never half painted.
        expect(target.dataset.state).toBe("waiting");
        await act(async () => decoded());
        expect(target.dataset.state).toBe("shown");
        expect(classesOf(target)).not.toContain("opacity-0");
      } finally {
        Reflect.deleteProperty(HTMLImageElement.prototype, "decode");
      }
    });

    it("REQ-ENG-08 one that fails leaves its strip's own ground and name, and the others alone", async () => {
      await mount();
      await act(async () => {
        image("points")?.dispatchEvent(new Event("error"));
      });
      expect(image("points")).toBeNull();
      expect(part(strip(container, "points"), "pass-cover")?.textContent).toBe(
        passViewer.passes.points.title,
      );
      expect(image("velocity")).not.toBeNull();
    });

    it("REQ-ENG-09 one that had loaded before the script ran is shown, not waited for", async () => {
      vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(
        true,
      );
      vi.spyOn(
        HTMLImageElement.prototype,
        "naturalWidth",
        "get",
      ).mockReturnValue(640);
      await mount();
      expect(image("final")?.dataset.state).toBe("shown");
    });
  });
});

describe("colour", () => {
  // Every pairing the viewer draws, with the ratio WCAG 2.2 asks of it. The
  // tags sit on the void at 86%, over a picture or a live pass: measured
  // below over white, the brightest a cell can be.
  const PAIRS: ReadonlyArray<[ColorName, ColorName, number, string]> = [
    ["violet", "surface", 4.5, "Pass 2 of 5 and the numbers in the list"],
    ["text", "surface", 4.5, "a pass's name and Show all five"],
    ["muted", "surface", 4.5, "a pass's words and a strip's own name"],
    ["text", "void", 4.5, "a strip's number"],
    ["glow", "void", 4.5, "the open strip's number"],
    ["muted", "void", 4.5, "Still"],
  ];

  it.each(PAIRS)(
    "REQ-A11Y-06 %s on %s meets %d to 1 (%s)",
    (foreground, background, needs) => {
      expect(
        contrastRatio(colors[foreground], colors[background]),
      ).toBeGreaterThanOrEqual(needs);
    },
  );

  it("REQ-A11Y-06 the void at 86% keeps every tag at 4.5 to 1 over a white cell", () => {
    const host = render();
    const grounds = [...host.querySelectorAll("[class*='bg-void/']")];
    expect(grounds.length).toBeGreaterThanOrEqual(PASSES.length);
    for (const ground of grounds) {
      expect(classesOf(ground)).toContain("bg-void/86");
    }
    const channel = (at: number) =>
      Math.round(
        0.86 * parseInt(colors.void.slice(at, at + 2), 16) + 0.14 * 255,
      )
        .toString(16)
        .padStart(2, "0");
    const ground: `#${string}` = `#${channel(1)}${channel(3)}${channel(5)}`;
    for (const colour of ["text", "glow", "muted"] as const) {
      expect(contrastRatio(colors[colour], ground)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
