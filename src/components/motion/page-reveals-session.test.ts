import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  REVEAL_START,
  TITLE_FADE,
  TITLE_REVEAL,
} from "@/components/story/motion-timing";
import type { CalmSnapshot } from "@/lib/calm-store";
import { loadMotion } from "@/lib/load-motion";

import {
  BLOCK_RISE,
  FOLLOW_S,
  readRevealItems,
  startReveals,
  type Place,
  type RevealMotion,
} from "./page-reveals-session";
import { REVEAL_WAITING, REVEALS_MODE } from "./reveal-marks";

type TriggerVars = {
  trigger?: Element;
  start?: string;
  once?: boolean;
  onEnter?: () => void;
};
type TweenVars = Record<string, unknown>;

/**
 * A stand-in for GSAP that records what the reveals make. Contexts collect
 * what is made inside them and revert it in reverse, as gsap.context does.
 * Tweens write their opacity and rise to the elements, so the tests see what
 * a visitor would.
 */
function createFakeMotion(options: { failSplit?: boolean } = {}) {
  type Revertible = { revert(): void };
  const stack: FakeContext[] = [];
  const triggers: FakeTrigger[] = [];
  const tweens: FakeTween[] = [];
  const splits: FakeSplit[] = [];

  function register(item: Revertible) {
    stack[stack.length - 1]?.items.push(item);
  }

  class FakeContext {
    items: Revertible[] = [];
    constructor(run: () => void) {
      stack.push(this);
      try {
        run();
      } finally {
        stack.pop();
      }
    }
    revert() {
      for (const item of this.items.splice(0).reverse()) item.revert();
    }
  }

  class FakeTrigger {
    isKilled = false;
    constructor(readonly vars: TriggerVars) {
      triggers.push(this);
      register(this);
    }
    kill() {
      this.isKilled = true;
    }
    revert() {
      this.kill();
    }
  }

  function paint(element: HTMLElement, vars: TweenVars) {
    element.style.opacity = String(vars.opacity);
    const rise = vars.y ?? vars.yPercent;
    if (rise !== undefined) {
      element.style.transform = `translateY(${String(rise)}${vars.y === undefined ? "%" : "px"})`;
    }
  }

  class FakeTween {
    isPlaying = false;
    delaySeconds = 0;
    readonly elements: HTMLElement[];
    constructor(
      targets: HTMLElement | HTMLElement[],
      readonly from: TweenVars,
      readonly to: TweenVars,
    ) {
      this.elements = Array.isArray(targets) ? targets : [targets];
      for (const element of this.elements) paint(element, from);
      tweens.push(this);
      register(this);
    }
    delay(seconds: number) {
      this.delaySeconds = seconds;
      return this;
    }
    restart() {
      this.isPlaying = true;
      for (const element of this.elements) paint(element, this.to);
      return this;
    }
    revert() {
      for (const element of this.elements) {
        element.style.removeProperty("opacity");
        element.style.removeProperty("transform");
        if (element.getAttribute("style") === "") {
          element.removeAttribute("style");
        }
      }
    }
  }

  class FakeSplit {
    isReverted = false;
    readonly words: HTMLElement[];
    readonly original: string;
    constructor(readonly element: HTMLElement) {
      if (options.failSplit) throw new Error("split failed");
      this.original = element.innerHTML;
      const text = element.textContent ?? "";
      element.setAttribute("aria-label", text);
      element.replaceChildren();
      this.words = text
        .split(/\s+/)
        .filter(Boolean)
        .map((word) => {
          const span = document.createElement("span");
          span.textContent = word;
          span.setAttribute("aria-hidden", "true");
          element.append(span);
          return span;
        });
      splits.push(this);
    }
    revert() {
      if (this.isReverted) return;
      this.isReverted = true;
      this.element.innerHTML = this.original;
      this.element.removeAttribute("aria-label");
    }
  }

  const motion = {
    gsap: {
      context: vi.fn((run: () => void) => new FakeContext(run)),
      fromTo: vi.fn(
        (
          targets: HTMLElement | HTMLElement[],
          from: TweenVars,
          to: TweenVars,
        ) => new FakeTween(targets, from, to),
      ),
    },
    ScrollTrigger: {
      create: vi.fn((vars: TriggerVars) => new FakeTrigger(vars)),
      refresh: vi.fn(),
    },
    SplitText: {
      create: vi.fn((element: HTMLElement) => new FakeSplit(element)),
    },
  };

  return {
    motion: motion as unknown as RevealMotion,
    triggers,
    tweens,
    splits,
    refresh: motion.ScrollTrigger.refresh,
    triggerOf: (element: Element) =>
      triggers.find((trigger) => trigger.vars.trigger === element),
    tweenOf: (element: Element) =>
      tweens.find((tween) =>
        tween.elements.some(
          (target) => target === element || element.contains(target),
        ),
      ),
  };
}

function calmOf(initial: boolean) {
  let snapshot: CalmSnapshot = {
    calm: initial,
    system: false,
    chosen: initial,
  };
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(calm: boolean) {
      snapshot = { calm, system: false, chosen: calm };
      for (const listener of listeners) listener();
    },
    get listenerCount() {
      return listeners.size;
    },
  };
}

const SCREEN = 800;

// A page with something in view, something below, a block inside a block, a
// title inside a block and a visually hidden title.
const PAGE = `
  <h1 id="top">Coup Online</h1>
  <h2 id="near-title">Summary</h2>
  <dl id="near-block" data-reveal><dt>Role</dt><dd>Solo project</dd></dl>
  <h2 class="sr-only" id="hidden-title">Hidden</h2>
  <section>
    <h2 id="far-title">The hard part</h2>
    <p id="prose">Words that stay as they are.</p>
    <div id="far-block" data-reveal>
      <h2 id="inside-title">Inside a block</h2>
      <a id="link" href="#results">A link</a>
      <div id="inner-block" data-reveal>Inner</div>
    </div>
    <div id="next-block" data-reveal>Next</div>
  </section>
`;

const TOPS: Record<string, number> = {
  "near-title": 300,
  "near-block": 500,
  "hidden-title": 2000,
  "far-title": 1400,
  "far-block": 1600,
  "inside-title": 1620,
  "inner-block": 1700,
  "next-block": 2400,
};

let root: HTMLElement;
let frames: Map<number, () => void>;
const stops: Array<() => void> = [];

function place(element: HTMLElement): Place {
  return {
    top: TOPS[element.id] ?? 0,
    isShown: element.id !== "hidden-title",
  };
}

function start(
  motion: RevealMotion,
  calm = calmOf(false),
  extra: { fonts?: Pick<FontFaceSet, "ready"> | null } = {},
) {
  const stop = startReveals(motion, {
    root,
    calm,
    view: { innerHeight: SCREEN },
    fonts: extra.fonts ?? null,
    place,
  });
  stops.push(stop);
  return stop;
}

function byId(id: string): HTMLElement {
  const element = root.querySelector<HTMLElement>(`#${id}`);
  if (element === null) throw new Error(`no #${id}`);
  return element;
}

function runFrames() {
  const due = [...frames.values()];
  frames.clear();
  for (const run of due) run();
}

beforeEach(() => {
  let next = 1;
  frames = new Map();
  vi.stubGlobal("requestAnimationFrame", (run: () => void) => {
    const handle = next++;
    frames.set(handle, run);
    return handle;
  });
  vi.stubGlobal("cancelAnimationFrame", (handle: number) => {
    frames.delete(handle);
  });
  root = document.createElement("main");
  root.id = "main";
  root.innerHTML = PAGE;
  document.body.append(root);
});

afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  root.remove();
  vi.unstubAllGlobals();
});

describe("what the reveals act on", () => {
  it("REQ-MOT-05 the outermost blocks and the part titles outside every block, in page order, leaving out what is not drawn", () => {
    const items = readRevealItems(root, place).map(
      ({ element, kind }) => `${element.id}:${kind}`,
    );
    expect(items).toEqual([
      "near-title:title",
      "near-block:block",
      "far-title:title",
      "far-block:block",
      "next-block:block",
    ]);
  });

  it("REQ-MOT-05 a title that holds more than words rises whole, as a block", () => {
    byId("far-title").innerHTML = "The <em>hard</em> part";
    const kinds = readRevealItems(root, place).map(({ kind }) => kind);
    expect(kinds[2]).toBe("block");
  });
});

describe("startReveals", () => {
  it("REQ-MOT-05 REQ-PERF-01 what is in view or above when they start stays as it is", () => {
    const fake = createFakeMotion();
    TOPS["near-title"] = -400;
    try {
      start(fake.motion);
    } finally {
      TOPS["near-title"] = 300;
    }
    for (const id of ["top", "near-title", "near-block"]) {
      const element = byId(id);
      expect(element.hasAttribute(REVEAL_WAITING)).toBe(false);
      expect(element.getAttribute("style")).toBeNull();
      expect(fake.triggerOf(element)).toBeUndefined();
    }
    expect(byId("near-title").childElementCount).toBe(0);
    expect(byId("prose").getAttribute("style")).toBeNull();
  });

  it("REQ-MOT-05 below the first screen a title rises word by word and a block rises 18 px and fades in, once, at the home story's point", () => {
    const fake = createFakeMotion();
    start(fake.motion);
    expect(root.getAttribute(REVEALS_MODE)).toBe("rise");

    const title = byId("far-title");
    expect(title.getAttribute("aria-label")).toBe("The hard part");
    const words = fake.tweenOf(title);
    expect(words?.from).toEqual({ yPercent: 100, opacity: 0 });
    expect(words?.to).toMatchObject({
      yPercent: 0,
      opacity: 1,
      ...TITLE_REVEAL,
      paused: true,
      lazy: false,
    });
    expect(
      [...title.children].map((word) => (word as HTMLElement).style.opacity),
    ).toEqual(["0", "0", "0"]);

    const block = byId("far-block");
    const rise = fake.tweenOf(block);
    expect(rise?.from).toEqual({ y: 18, opacity: 0 });
    expect(rise?.to).toMatchObject({
      y: 0,
      opacity: 1,
      duration: 0.8,
      ease: "power3.out",
      paused: true,
      lazy: false,
      clearProps: "transform,opacity",
    });
    expect(BLOCK_RISE).toEqual({ y: 18, duration: 0.8, ease: "power3.out" });
    expect(block.style.transform).toBe("translateY(18px)");

    for (const element of [title, block, byId("next-block")]) {
      expect(element.hasAttribute(REVEAL_WAITING)).toBe(true);
      expect(fake.triggerOf(element)?.vars).toMatchObject({
        start: REVEAL_START,
        once: true,
      });
    }
    // A block takes what is inside it along: no reveal of their own.
    expect(fake.triggerOf(byId("inner-block"))).toBeUndefined();
    expect(fake.triggerOf(byId("inside-title"))).toBeUndefined();
    expect(byId("inside-title").childElementCount).toBe(0);
    expect(fake.triggers).toHaveLength(3);
  });

  it("REQ-MOT-05 reaching its point plays a reveal once and clears its waiting mark; those reached on one frame follow one another", () => {
    const fake = createFakeMotion();
    start(fake.motion);
    const block = byId("far-block");
    const next = byId("next-block");
    fake.triggerOf(block)?.vars.onEnter?.();
    fake.triggerOf(next)?.vars.onEnter?.();
    expect(block.hasAttribute(REVEAL_WAITING)).toBe(false);
    expect(block.style.opacity).toBe("1");
    expect(fake.tweenOf(block)?.delaySeconds).toBe(0);
    expect(fake.tweenOf(next)?.delaySeconds).toBeCloseTo(FOLLOW_S);

    // A new frame starts the count again.
    runFrames();
    fake.triggerOf(byId("far-title"))?.vars.onEnter?.();
    expect(fake.tweenOf(byId("far-title"))?.delaySeconds).toBe(0);
  });

  it("REQ-MOT-05 REQ-A11Y-03 calm: every reveal is a fade of 0.3 s, nothing split and nothing moving", () => {
    const fake = createFakeMotion();
    start(fake.motion, calmOf(true));
    expect(root.getAttribute(REVEALS_MODE)).toBe("fade");
    expect(fake.splits).toHaveLength(0);
    for (const id of ["far-title", "far-block", "next-block"]) {
      const tween = fake.tweenOf(byId(id));
      expect(tween?.from).toEqual({ opacity: 0 });
      expect(tween?.to).toMatchObject({ opacity: 1, ...TITLE_FADE });
      expect(tween?.to).not.toHaveProperty("y");
      expect(byId(id).style.transform).toBe("");
    }
    expect(TITLE_FADE.duration).toBe(0.3);
    fake.triggerOf(byId("far-block"))?.vars.onEnter?.();
    fake.triggerOf(byId("next-block"))?.vars.onEnter?.();
    expect(fake.tweenOf(byId("next-block"))?.delaySeconds).toBe(0);
  });

  it("REQ-MOT-05 REQ-A11Y-04 a calm switch while some wait rebuilds those as fades, and back as rises; what was revealed stays", () => {
    const fake = createFakeMotion();
    const calm = calmOf(false);
    start(fake.motion, calm);
    fake.triggerOf(byId("far-title"))?.vars.onEnter?.();

    calm.set(true);
    expect(root.getAttribute(REVEALS_MODE)).toBe("fade");
    const title = byId("far-title");
    expect(title.childElementCount).toBe(0);
    expect(title.getAttribute("style")).toBeNull();
    expect(title.hasAttribute(REVEAL_WAITING)).toBe(false);
    const faded = fake.tweens.slice(-2);
    expect(faded.map((tween) => tween.from)).toEqual([
      { opacity: 0 },
      { opacity: 0 },
    ]);
    expect(byId("far-block").hasAttribute(REVEAL_WAITING)).toBe(true);

    calm.set(false);
    expect(root.getAttribute(REVEALS_MODE)).toBe("rise");
    expect(fake.tweenOf(byId("far-block"))).toBeDefined();
    expect(fake.tweens.slice(-2).map((tween) => tween.from)).toEqual([
      { y: 18, opacity: 0 },
      { y: 18, opacity: 0 },
    ]);
    // The revealed title is not split again.
    expect(title.childElementCount).toBe(0);
  });

  it("REQ-MOT-05 REQ-A11Y-01 focus that lands inside a waiting block reveals it at once (WCAG 2.4.7)", () => {
    const fake = createFakeMotion();
    start(fake.motion);
    const block = byId("far-block");
    byId("link").dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    expect(block.hasAttribute(REVEAL_WAITING)).toBe(false);
    expect(block.style.opacity).toBe("1");
    expect(fake.tweenOf(block)?.delaySeconds).toBe(0);
    expect(fake.triggerOf(block)?.isKilled).toBe(true);
    expect(byId("next-block").hasAttribute(REVEAL_WAITING)).toBe(true);
  });

  it("REQ-MOT-05 the triggers are measured again once a frame when the page's height changes", () => {
    let observed: (() => void) | null = null;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          observed = callback;
        }
        observe() {}
        disconnect() {
          observed = null;
        }
      },
    );
    let height = 3000;
    root.getBoundingClientRect = () => ({ height }) as DOMRect;
    const fake = createFakeMotion();
    const stop = start(fake.motion);
    expect(fake.refresh).not.toHaveBeenCalled();
    height = 3400;
    (observed as (() => void) | null)?.();
    (observed as (() => void) | null)?.();
    runFrames();
    expect(fake.refresh).toHaveBeenCalledTimes(1);
    stop();
    expect(observed).toBeNull();
  });

  it("REQ-MOT-05 REQ-SCR-04 the teardown reverts every reveal, kills every trigger and removes every listener", () => {
    const fake = createFakeMotion();
    const calm = calmOf(false);
    const before = root.innerHTML;
    // main stays across pages, so a listener left on it would pile up.
    const added = vi.spyOn(root, "addEventListener");
    const removed = vi.spyOn(root, "removeEventListener");
    const stop = start(fake.motion, calm);
    fake.triggerOf(byId("far-block"))?.vars.onEnter?.();
    stop();
    expect(added.mock.calls.length).toBeGreaterThan(0);
    for (const [type, listener] of added.mock.calls) {
      expect(
        removed.mock.calls.some(
          (call) => call[0] === type && call[1] === listener,
        ),
        type,
      ).toBe(true);
    }

    expect(fake.triggers.every((trigger) => trigger.isKilled)).toBe(true);
    expect(fake.splits.every((split) => split.isReverted)).toBe(true);
    expect(root.querySelector(`[${REVEAL_WAITING}]`)).toBeNull();
    expect(root.hasAttribute(REVEALS_MODE)).toBe(false);
    expect(root.innerHTML).toBe(before);
    expect(calm.listenerCount).toBe(0);
    expect(frames.size).toBe(0);

    // Focus and calm no longer reach it; a second stop does nothing.
    const made = fake.tweens.length;
    byId("link").dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    calm.set(true);
    stop();
    expect(fake.tweens).toHaveLength(made);
    expect(root.innerHTML).toBe(before);
  });

  it("REQ-MOT-05 REQ-CNT-01 a setup that fails part way leaves nothing hidden and passes the error on", () => {
    const fake = createFakeMotion({ failSplit: true });
    const before = root.innerHTML;
    expect(() => start(fake.motion)).toThrow("split failed");
    expect(root.innerHTML).toBe(before);
    expect(root.querySelector(`[${REVEAL_WAITING}]`)).toBeNull();
    expect(root.hasAttribute(REVEALS_MODE)).toBe(false);
  });

  it("REQ-MOT-05 late fonts measure the triggers again", async () => {
    const fake = createFakeMotion();
    start(fake.motion, calmOf(false), {
      fonts: { ready: Promise.resolve() as unknown as FontFaceSet["ready"] },
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(fake.refresh).toHaveBeenCalledTimes(1);
  });
});

describe("reveals with the pinned GSAP", () => {
  beforeEach(() => {
    // jsdom has no matchMedia, which ScrollTrigger calls when it registers,
    // nor scrolling, which it uses to restore the position after it measures.
    vi.stubGlobal("matchMedia", (media: string) => ({
      media,
      matches: false,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    vi.stubGlobal("scrollTo", () => undefined);
  });

  it.each([false, true])(
    "REQ-MOT-05 REQ-SCR-04 calm %s: starting and tearing down leaves no ScrollTrigger and the page as it was",
    async (calm) => {
      const motion = await loadMotion();
      const before = root.innerHTML;
      const stop = start(motion, calmOf(calm));
      expect(motion.ScrollTrigger.getAll()).toHaveLength(3);
      const block = byId("far-block");
      expect(block.style.opacity).toBe("0");
      if (calm) {
        expect(block.style.transform).toBe("");
        expect(byId("far-title").hasAttribute("aria-label")).toBe(false);
      } else {
        expect(block.style.transform).toContain("18px");
        expect(byId("far-title").getAttribute("aria-label")).toBe(
          "The hard part",
        );
      }

      stop();
      expect(motion.ScrollTrigger.getAll()).toHaveLength(0);
      // GSAP's revert may leave an empty style attribute; nothing in it.
      for (const element of root.querySelectorAll<HTMLElement>("[style]")) {
        expect(element.style.cssText).toBe("");
        element.removeAttribute("style");
      }
      // With no layout, GSAP reads a transform by putting the element back
      // before its next element, so the white space between tags moves in
      // jsdom; a browser lays the block out and moves nothing.
      const tags = (html: string) => html.replace(/>\s+</g, "><").trim();
      expect(tags(root.innerHTML)).toBe(tags(before));
    },
  );
});
