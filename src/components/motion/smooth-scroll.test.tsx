import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { calmStore, createCalmStore } from "@/lib/calm-store";
import { createOverlayStore, overlayStore } from "@/lib/overlay-store";
import { wheelSteps } from "@/lib/wheel-steps";

import {
  createSectionScroller,
  GLIDE_CHECK_MS,
  GLIDE_LANDED_PX,
  GLIDE_RETRIES,
  GLIDE_WATCH_MS,
  SECTION_GLIDE_EVENT,
  scrollToSection,
  type SectionGlide,
} from "./scroll-to-section";
import { SmoothScroll } from "./smooth-scroll";
import {
  createSmoothScroll,
  scrollsNatively,
  stepWheel,
  type LenisInput,
  type SmoothScrollModules,
} from "./smooth-scroll-session";

const mocks = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const reducedMotion = {
    matches: false,
    addEventListener: (_type: string, listener: () => void) => {
      listeners.add(listener);
    },
    removeEventListener: (_type: string, listener: () => void) => {
      listeners.delete(listener);
    },
  };
  const scheduled: Array<{ run: () => void; isCancelled: boolean }> = [];
  return {
    scheduled,
    /** Records what afterFirstContent was given; passFirstContent runs it. */
    schedule(run: () => void) {
      const entry = { run, isCancelled: false };
      scheduled.push(entry);
      return () => {
        entry.isCancelled = true;
      };
    },
    loadLenis: vi.fn(),
    loadScrollTrigger: vi.fn(),
    loadMotion: vi.fn(),
    calmWindow: {
      matchMedia: () => reducedMotion,
      sessionStorage: {
        getItem: () => null,
        setItem: () => undefined,
        removeItem: () => undefined,
      },
    },
  };
});

vi.mock("@/lib/load-motion", () => ({
  loadLenis: mocks.loadLenis,
  loadScrollTrigger: mocks.loadScrollTrigger,
  loadMotion: mocks.loadMotion,
}));
vi.mock("../engine/after-first-content", () => ({
  afterFirstContent: mocks.schedule,
}));
vi.mock("@/lib/calm-store", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/calm-store")>();
  return {
    ...actual,
    calmStore: actual.createCalmStore(mocks.calmWindow as unknown as Window),
  };
});

const { schedule } = mocks;

async function passFirstContent() {
  const due = mocks.scheduled.filter((entry) => !entry.isCancelled);
  mocks.scheduled.length = 0;
  await act(async () => {
    for (const entry of due) entry.run();
  });
}

/** Lets a load's promise chain finish. */
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

type FakeLenis = {
  readonly args: unknown[];
  readonly scrollCallbacks: Array<() => void>;
  /** True while a wheel glide runs. */
  isSmooth: boolean;
  animatedScroll: number;
  targetScroll: number;
  userData: Record<string, unknown>;
  raf: ReturnType<typeof vi.fn>;
  scrollTo: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  destroy: ReturnType<typeof vi.fn>;
};

function fakeModules() {
  const instances: FakeLenis[] = [];
  const tickerCallbacks = new Set<(time: number) => void>();

  class Lenis implements FakeLenis {
    readonly args: unknown[];
    readonly scrollCallbacks: Array<() => void> = [];
    isSmooth = false;
    animatedScroll = 0;
    targetScroll = 0;
    userData: Record<string, unknown> = {};
    raf = vi.fn();
    // As Lenis does: the glide starts and keeps what it was given.
    scrollTo = vi.fn(
      (
        _target: HTMLElement,
        options: { userData: Record<string, unknown> },
      ) => {
        this.isSmooth = true;
        this.userData = options.userData;
      },
    );
    stop = vi.fn();
    start = vi.fn();
    destroy = vi.fn();
    constructor(...args: unknown[]) {
      this.args = args;
      instances.push(this);
    }
    on(event: string, callback: () => void) {
      if (event === "scroll") this.scrollCallbacks.push(callback);
      return () => undefined;
    }
  }

  const ticker = {
    add: vi.fn((callback: (time: number) => void) => {
      tickerCallbacks.add(callback);
    }),
    remove: vi.fn((callback: (time: number) => void) => {
      tickerCallbacks.delete(callback);
    }),
    lagSmoothing: vi.fn(),
  };
  const ScrollTrigger = { update: vi.fn() };
  const modules: SmoothScrollModules = {
    Lenis,
    gsap: { ticker },
    ScrollTrigger,
  };

  return {
    modules,
    instances,
    ticker,
    tickerCallbacks,
    ScrollTrigger,
    /** One GSAP tick, time in seconds as GSAP gives it. */
    tick(seconds: number) {
      tickerCallbacks.forEach((callback) => callback(seconds));
    },
  };
}

function fakeDevice({ system = false, coarse = false } = {}) {
  const motionListeners = new Set<() => void>();
  const motionQuery = {
    matches: system,
    addEventListener: (_type: string, listener: () => void) => {
      motionListeners.add(listener);
    },
    removeEventListener: (_type: string, listener: () => void) => {
      motionListeners.delete(listener);
    },
  };
  const calm = createCalmStore({
    matchMedia: () => motionQuery,
    sessionStorage: {
      getItem: () => null,
      setItem: () => undefined,
      removeItem: () => undefined,
    },
  } as unknown as Window);

  const pointerListeners = new Set<() => void>();
  const pointer = {
    matches: coarse,
    addEventListener: vi.fn((_type: string, listener: () => void) => {
      pointerListeners.add(listener);
    }),
    removeEventListener: vi.fn((_type: string, listener: () => void) => {
      pointerListeners.delete(listener);
    }),
  };

  // The real overlay store, counting who listens.
  const overlays = createOverlayStore();
  const overlayListeners = new Set<() => void>();
  const overlay: typeof overlays = {
    ...overlays,
    subscribe(listener) {
      overlayListeners.add(listener);
      const unsubscribe = overlays.subscribe(listener);
      return () => {
        overlayListeners.delete(listener);
        unsubscribe();
      };
    },
  };
  const sections = createSectionScroller({ overlay, calm });
  const setGlide = vi.spyOn(sections, "setGlide");

  return {
    calm,
    pointer,
    overlay,
    overlayListeners,
    sections,
    setGlide,
    motionListeners,
    pointerListeners,
    setSystem(next: boolean) {
      motionQuery.matches = next;
      motionListeners.forEach((listener) => listener());
    },
    setCoarse(next: boolean) {
      pointer.matches = next;
      pointerListeners.forEach((listener) => listener());
    },
  };
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.scheduled.length = 0;
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("smooth scroll session", () => {
  const sessions: Array<{ dispose(): void }> = [];

  function setUp(device = fakeDevice()) {
    const fake = fakeModules();
    const load = vi.fn(async () => fake.modules);
    const session = createSmoothScroll({
      calm: device.calm,
      pointer: device.pointer,
      overlay: device.overlay,
      sections: device.sections,
      load,
      schedule,
    });
    sessions.push(session);
    return { device, fake, load, session };
  }

  afterEach(() => {
    for (const session of sessions.splice(0)) session.dispose();
  });

  it("REQ-PERF-04 loads nothing before first content", async () => {
    const { load } = setUp();
    await settle();
    expect(load).not.toHaveBeenCalled();

    await passFirstContent();
    await settle();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("REQ-SCR-03 on a fine pointer with calm off, wires Lenis to GSAP's ticker as the Lenis README does", async () => {
    const { fake } = setUp();
    await passFirstContent();
    await settle();

    expect(fake.instances).toHaveLength(1);
    const lenis = fake.instances[0];
    // Lenis's defaults except three: a click on a link to another page stops
    // the inertia, so the new page starts at its top; virtualScroll hands
    // the making-of's slide its wheel steps; prevent leaves what scrolls by
    // itself alone. The wheel keeps its distance and syncTouch stays false
    // (REQ-SCR-02).
    expect(lenis?.args).toEqual([
      {
        stopInertiaOnNavigate: true,
        virtualScroll: expect.any(Function),
        prevent: scrollsNatively,
      },
    ]);
    expect(lenis?.scrollCallbacks).toEqual([fake.ScrollTrigger.update]);
    expect(fake.ticker.add).toHaveBeenCalledTimes(1);
    expect(fake.ticker.lagSmoothing).toHaveBeenCalledWith(0);

    fake.tick(2.5);
    expect(lenis?.raf).toHaveBeenCalledWith(2500);
  });

  it("REQ-SCR-02 the Lenis made after first content hands every input to stepWheel with its own target", async () => {
    const { fake } = setUp();
    await passFirstContent();
    await settle();
    const lenis = fake.instances[0];
    const options = lenis?.args[0] as {
      virtualScroll: (data: LenisInput) => boolean;
    };
    if (lenis === undefined) throw new Error("No Lenis was made");
    lenis.targetScroll = 300;
    wheelSteps.set((target) => target + 50);
    const data: LenisInput = {
      deltaX: 0,
      deltaY: 100,
      event: { type: "wheel", ctrlKey: false } as WheelEvent,
    };
    expect(options.virtualScroll(data)).toBe(true);
    expect(data.deltaY).toBe(50);
    wheelSteps.reset();
  });

  it("REQ-SCR-03 never loads or creates Lenis on a coarse primary pointer", async () => {
    const { fake, load } = setUp(fakeDevice({ coarse: true }));
    await passFirstContent();
    await settle();

    expect(load).not.toHaveBeenCalled();
    expect(fake.instances).toHaveLength(0);
  });

  it("REQ-SCR-03 a browser that cannot answer the pointer question keeps native scroll", async () => {
    const device = fakeDevice();
    const load = vi.fn(async () => fakeModules().modules);
    createSmoothScroll({
      calm: device.calm,
      pointer: null,
      overlay: device.overlay,
      sections: device.sections,
      load,
      schedule,
    });
    await passFirstContent();
    await settle();

    expect(load).not.toHaveBeenCalled();
  });

  it("REQ-A11Y-03 never loads or creates Lenis under reduced motion", async () => {
    const { fake, load } = setUp(fakeDevice({ system: true }));
    await passFirstContent();
    await settle();

    expect(load).not.toHaveBeenCalled();
    expect(fake.instances).toHaveLength(0);
  });

  it("REQ-A11Y-04 calm turning on destroys Lenis and its ticker callback; turning off creates it again", async () => {
    const { device, fake, load } = setUp();
    await passFirstContent();
    await settle();
    const first = fake.instances[0];
    const tick = fake.ticker.add.mock.calls[0]?.[0];

    device.calm.setChosen(true);
    expect(first?.destroy).toHaveBeenCalledTimes(1);
    expect(fake.ticker.remove).toHaveBeenCalledWith(tick);
    expect(fake.tickerCallbacks.size).toBe(0);
    expect(fake.ticker.lagSmoothing).toHaveBeenLastCalledWith(500, 33);

    device.calm.setChosen(false);
    await settle();
    expect(fake.instances).toHaveLength(2);
    expect(fake.tickerCallbacks.size).toBe(1);
    expect(load).toHaveBeenCalledTimes(1);

    fake.tick(1);
    expect(first?.raf).not.toHaveBeenCalled();
    expect(fake.instances[1]?.raf).toHaveBeenCalledWith(1000);
  });

  it("REQ-A11Y-03 reduced motion turning on mid-visit destroys Lenis", async () => {
    const { device, fake } = setUp();
    await passFirstContent();
    await settle();

    device.setSystem(true);
    expect(fake.instances[0]?.destroy).toHaveBeenCalledTimes(1);
    device.calm.setChosen(false);
    await settle();
    expect(fake.instances).toHaveLength(1);
  });

  it("REQ-SCR-03 a primary pointer that turns coarse stops Lenis, and a fine one starts it again", async () => {
    const { device, fake } = setUp();
    await passFirstContent();
    await settle();

    device.setCoarse(true);
    expect(fake.instances[0]?.destroy).toHaveBeenCalledTimes(1);
    device.setCoarse(false);
    await settle();
    expect(fake.instances).toHaveLength(2);
  });

  it("REQ-A11Y-04 calm that arrives while Lenis loads means no Lenis; calm that leaves again still gives one", async () => {
    const device = fakeDevice();
    const fake = fakeModules();
    let finish = (value: SmoothScrollModules) => {
      void value;
    };
    const load = vi.fn(
      () =>
        new Promise<SmoothScrollModules>((resolve) => {
          finish = resolve;
        }),
    );
    createSmoothScroll({
      calm: device.calm,
      pointer: device.pointer,
      overlay: device.overlay,
      sections: device.sections,
      load,
      schedule,
    });
    await passFirstContent();

    device.calm.setChosen(true);
    finish(fake.modules);
    await settle();
    expect(fake.instances).toHaveLength(0);

    device.calm.setChosen(false);
    await settle();
    expect(fake.instances).toHaveLength(1);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("REQ-SCR-04 dispose destroys Lenis and removes the ticker callback and every listener", async () => {
    const { device, fake, session } = setUp();
    await passFirstContent();
    await settle();
    expect(device.motionListeners.size).toBe(1);
    expect(device.pointerListeners.size).toBe(1);

    session.dispose();
    session.dispose();
    expect(fake.instances[0]?.destroy).toHaveBeenCalledTimes(1);
    expect(fake.tickerCallbacks.size).toBe(0);
    expect(device.motionListeners.size).toBe(0);
    expect(device.pointerListeners.size).toBe(0);

    device.calm.setChosen(true);
    device.calm.setChosen(false);
    await settle();
    expect(fake.instances).toHaveLength(1);
  });

  it("REQ-PERF-04 a dispose before first content cancels the wait and loads nothing", async () => {
    const { load, session } = setUp();
    session.dispose();
    await passFirstContent();
    await settle();
    expect(load).not.toHaveBeenCalled();
  });

  it("REQ-SCR-04 a dispose while Lenis loads creates no Lenis", async () => {
    const device = fakeDevice();
    const fake = fakeModules();
    let finish = (value: SmoothScrollModules) => {
      void value;
    };
    const session = createSmoothScroll({
      calm: device.calm,
      pointer: device.pointer,
      overlay: device.overlay,
      sections: device.sections,
      load: () =>
        new Promise<SmoothScrollModules>((resolve) => {
          finish = resolve;
        }),
      schedule,
    });
    await passFirstContent();

    session.dispose();
    finish(fake.modules);
    await settle();
    expect(fake.instances).toHaveLength(0);
    expect(fake.ticker.add).not.toHaveBeenCalled();
  });

  it("REQ-SCR-03 a failed load keeps native scroll, is logged, and is tried again on the next change", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const device = fakeDevice();
    const fake = fakeModules();
    const load = vi
      .fn<() => Promise<SmoothScrollModules>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(fake.modules);
    createSmoothScroll({
      calm: device.calm,
      pointer: device.pointer,
      overlay: device.overlay,
      sections: device.sections,
      load,
      schedule,
    });
    await passFirstContent();
    await settle();
    expect(fake.instances).toHaveLength(0);
    expect(logged.mock.calls[0]?.[0]).toBe("smooth scroll: no-lenis");

    device.calm.setChosen(true);
    device.calm.setChosen(false);
    await settle();
    expect(load).toHaveBeenCalledTimes(2);
    expect(fake.instances).toHaveLength(1);
  });

  describe("a native scroll during a wheel glide", () => {
    const SCROLL_KEYS = [
      " ",
      "PageUp",
      "PageDown",
      "ArrowUp",
      "ArrowDown",
      "Home",
      "End",
    ];

    /** A link with an arrow inside it, as TextLink draws one. */
    function addLink(href: string) {
      const link = document.createElement("a");
      link.setAttribute("href", href);
      const arrow = document.createElement("span");
      arrow.textContent = "→";
      link.append("Skip intro", arrow);
      document.body.append(link);
      return { link, arrow };
    }

    // jsdom would follow the link; only the order of the listeners matters.
    function clickOn(element: Element) {
      element.addEventListener("click", (event) => event.preventDefault(), {
        once: true,
      });
      element.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true }),
      );
    }

    function press(target: EventTarget, key: string) {
      target.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
      );
    }

    /** A Lenis with a wheel glide running. */
    async function withLenis() {
      const set = setUp();
      await passFirstContent();
      await settle();
      const lenis = set.fake.instances[0];
      if (lenis === undefined) throw new Error("No Lenis was made");
      lenis.isSmooth = true;
      return { ...set, lenis };
    }

    /**
     * How many times the glide was ended: stop() and then start(), the
     * public way to Lenis's private reset().
     */
    function glideEnds(lenis: FakeLenis | undefined): number {
      const stops = lenis?.stop.mock.invocationCallOrder ?? [];
      const starts = lenis?.start.mock.invocationCallOrder ?? [];
      expect(starts).toHaveLength(stops.length);
      stops.forEach((order, index) => {
        expect(order).toBeLessThan(starts[index] ?? 0);
      });
      return stops.length;
    }

    /** A same-page link click, a Page Down and a focus change. */
    function scrollNatively() {
      clickOn(addLink("#work").arrow);
      press(document.body, "PageDown");
      const button = document.createElement("button");
      document.body.append(button);
      button.focus();
    }

    it("REQ-NAV-01 REQ-SCR-02 a click on a link to a place on this page stops the glide before the link acts", async () => {
      const { lenis } = await withLenis();

      for (const href of ["#work", "#main", "/#work", "?view=all#work", "#"]) {
        const { link, arrow } = addLink(href);
        let endsAtLink = 0;
        link.addEventListener("click", () => {
          endsAtLink = glideEnds(lenis);
        });
        const before = glideEnds(lenis);
        clickOn(arrow);
        expect(glideEnds(lenis), href).toBe(before + 1);
        expect(endsAtLink, `${href}: ended before the link's own click`).toBe(
          before + 1,
        );
      }
    });

    it("REQ-SCR-02 a click on a link to another page or site, or off any link, leaves the glide alone", async () => {
      const { lenis } = await withLenis();

      for (const href of [
        "/work",
        "/work#coup-online",
        "/about?view=all",
        "https://example.com/#work",
      ]) {
        clickOn(addLink(href).arrow);
      }
      const text = document.createElement("p");
      document.body.append(text);
      clickOn(text);
      expect(glideEnds(lenis)).toBe(0);
    });

    it("REQ-SCR-02 each scroll key stops the glide before the browser scrolls; other keys and keys in a text field do not", async () => {
      const { lenis } = await withLenis();
      let endsAtBody = 0;
      document.body.addEventListener("keydown", () => {
        endsAtBody = glideEnds(lenis);
      });

      for (const [index, key] of SCROLL_KEYS.entries()) {
        press(document.body, key);
        expect(glideEnds(lenis), JSON.stringify(key)).toBe(index + 1);
        expect(endsAtBody, JSON.stringify(key)).toBe(index + 1);
      }

      for (const key of ["a", "Enter", "Tab", "Escape", "ArrowLeft"]) {
        press(document.body, key);
      }
      const input = document.createElement("input");
      const area = document.createElement("textarea");
      document.body.append(input, area);
      for (const key of SCROLL_KEYS) {
        press(input, key);
        press(area, key);
      }
      expect(glideEnds(lenis)).toBe(SCROLL_KEYS.length);
    });

    it("REQ-NAV-01 REQ-SCR-02 a focus change stops the glide, so the scroll that brings the focused element into view stands", async () => {
      const { lenis } = await withLenis();
      const first = document.createElement("button");
      const second = document.createElement("a");
      second.setAttribute("href", "/work");
      document.body.append(first, second);

      first.focus();
      expect(glideEnds(lenis)).toBe(1);
      second.focus();
      expect(glideEnds(lenis)).toBe(2);
    });

    it("REQ-SCR-02 a scroll Lenis did not write, such as a scrollbar drag, ends the glide; its own writes do not", async () => {
      const { lenis } = await withLenis();
      const scrollTo = (y: number) => {
        Object.defineProperty(window, "scrollY", {
          configurable: true,
          value: y,
        });
        window.dispatchEvent(new Event("scroll"));
      };
      try {
        lenis.animatedScroll = 1000.4;
        scrollTo(1000);
        scrollTo(1001.5);
        expect(glideEnds(lenis)).toBe(0);

        scrollTo(2400);
        expect(glideEnds(lenis)).toBe(1);

        lenis.isSmooth = false;
        scrollTo(3000);
        expect(glideEnds(lenis)).toBe(1);
      } finally {
        Reflect.deleteProperty(window, "scrollY");
      }
    });

    it("REQ-SCR-02 with no glide running, a click, key or focus leaves Lenis alone", async () => {
      const { lenis } = await withLenis();
      lenis.isSmooth = false;
      scrollNatively();
      expect(glideEnds(lenis)).toBe(0);
    });

    it("REQ-SCR-02 REQ-SCR-04 REQ-A11Y-04 no click, key or focus reaches a Lenis that calm or a dispose removed", async () => {
      const { device, fake, session, lenis } = await withLenis();

      device.calm.setChosen(true);
      scrollNatively();
      expect(glideEnds(lenis)).toBe(0);

      device.calm.setChosen(false);
      await settle();
      const next = fake.instances[1];
      if (next !== undefined) next.isSmooth = true;
      scrollNatively();
      expect(glideEnds(next)).toBe(3);
      expect(glideEnds(lenis)).toBe(0);

      session.dispose();
      scrollNatively();
      expect(glideEnds(next)).toBe(3);
      expect(glideEnds(lenis)).toBe(0);
    });

    it("REQ-SCR-02 a step back or forward through the history stops the glide, so the page it lands on is not carried on", async () => {
      const { lenis } = await withLenis();
      window.dispatchEvent(new PopStateEvent("popstate"));
      expect(glideEnds(lenis)).toBe(1);

      lenis.isSmooth = false;
      window.dispatchEvent(new PopStateEvent("popstate"));
      expect(glideEnds(lenis)).toBe(1);
    });

    it("REQ-NAV-04 the palette's glide to a chapter goes on when focus is given back, but a key, a stray scroll or a history step still end it", async () => {
      const { device, lenis } = await withLenis();
      lenis.isSmooth = false;
      const work = document.createElement("section");
      work.id = "work";
      const opener = document.createElement("button");
      document.body.append(work, opener);

      expect(device.sections.scrollToSection("work")).toBe(true);
      expect(lenis.scrollTo).toHaveBeenCalledExactlyOnceWith(work, {
        userData: { section: true },
      });
      opener.focus();
      expect(glideEnds(lenis)).toBe(0);

      press(document.body, "PageDown");
      expect(glideEnds(lenis)).toBe(1);

      device.sections.scrollToSection("#work");
      window.dispatchEvent(new PopStateEvent("popstate"));
      expect(glideEnds(lenis)).toBe(2);

      // A wheel glide carries no mark, so a focus ends it as before.
      lenis.userData = {};
      lenis.isSmooth = true;
      work.tabIndex = -1;
      work.focus();
      expect(glideEnds(lenis)).toBe(3);
    });
  });

  describe("with the menu or the palette open", () => {
    /** A Lenis made after first content, with no glide running yet. */
    async function withLenis(device = fakeDevice()) {
      const set = setUp(device);
      await passFirstContent();
      await settle();
      const lenis = set.fake.instances[0];
      if (lenis === undefined) throw new Error("No Lenis was made");
      return { ...set, lenis };
    }

    function options(lenis: FakeLenis) {
      return lenis.args[0] as {
        virtualScroll: (data: LenisInput) => boolean;
        prevent: (node: HTMLElement) => boolean;
      };
    }

    it("REQ-NAV-03 REQ-NAV-04 an overlay opening stops Lenis, ending any glide, and its closing starts it again", async () => {
      const { device, lenis } = await withLenis();

      device.overlay.open("menu");
      expect(lenis.stop).toHaveBeenCalledTimes(1);
      expect(lenis.start).not.toHaveBeenCalled();

      // A switch to the palette keeps it held, with no second stop.
      device.overlay.open("palette");
      expect(lenis.stop).toHaveBeenCalledTimes(1);

      device.overlay.close();
      expect(lenis.start).toHaveBeenCalledTimes(1);
      const [stopped] = lenis.stop.mock.invocationCallOrder;
      const [started] = lenis.start.mock.invocationCallOrder;
      expect(stopped).toBeLessThan(started ?? 0);
    });

    it("REQ-NAV-03 a Lenis made while an overlay is open starts held, and the closing lets it go", async () => {
      const device = fakeDevice();
      device.overlay.open("palette");
      const { lenis } = await withLenis(device);
      expect(lenis.stop).toHaveBeenCalledTimes(1);

      device.overlay.close();
      expect(lenis.start).toHaveBeenCalledTimes(1);
    });

    it("REQ-NAV-03 REQ-SCR-02 while held, no key, click, focus or history step reaches Lenis", async () => {
      const { device, lenis } = await withLenis();
      device.overlay.open("menu");
      lenis.isSmooth = true;
      const link = document.createElement("a");
      link.setAttribute("href", "#contact");
      link.addEventListener("click", (event) => event.preventDefault());
      const button = document.createElement("button");
      document.body.append(link, button);

      link.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true }),
      );
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "PageDown", bubbles: true }),
      );
      button.focus();
      window.dispatchEvent(new PopStateEvent("popstate"));
      expect(lenis.stop).toHaveBeenCalledTimes(1);
      expect(lenis.start).not.toHaveBeenCalled();
    });

    it("REQ-NAV-03 REQ-SCR-02 while held, every input passes Lenis's hook as it came and the making-of's wheel step is never asked", async () => {
      const { device, lenis } = await withLenis();
      const asked = vi.fn(() => 900);
      wheelSteps.set(asked);
      device.overlay.open("palette");
      let prevented = false;
      const data: LenisInput = {
        deltaX: 0,
        deltaY: 100,
        event: {
          type: "wheel",
          ctrlKey: false,
          cancelable: true,
          preventDefault: () => {
            prevented = true;
          },
        } as unknown as WheelEvent,
      };

      expect(options(lenis).virtualScroll(data)).toBe(true);
      expect(data.deltaY).toBe(100);
      expect(prevented).toBe(false);
      expect(asked).not.toHaveBeenCalled();

      device.overlay.close();
      options(lenis).virtualScroll(data);
      expect(asked).toHaveBeenCalledTimes(1);
      wheelSteps.reset();
    });

    it("REQ-NAV-03 REQ-NAV-04 a dialog's panel scrolls natively, so a held Lenis never cancels its wheel", async () => {
      const { lenis } = await withLenis();
      const dialog = document.createElement("div");
      dialog.setAttribute("role", "dialog");
      const plain = document.createElement("div");
      expect(options(lenis).prevent(dialog)).toBe(true);
      expect(options(lenis).prevent(plain)).toBe(false);
    });

    it("REQ-NAV-04 the session hands Lenis's glide to the palette's scroll while Lenis lives, and takes it back when Lenis goes", async () => {
      const { device, lenis, session } = await withLenis();
      const contact = document.createElement("section");
      contact.id = "contact";
      contact.scrollIntoView = vi.fn();
      document.body.append(contact);
      expect(device.setGlide).toHaveBeenCalledTimes(1);

      device.sections.scrollToSection("contact");
      expect(lenis.scrollTo).toHaveBeenCalledTimes(1);

      // Calm removes Lenis: the browser's own scroll takes over, as a jump.
      device.calm.setChosen(true);
      device.sections.scrollToSection("contact");
      expect(lenis.scrollTo).toHaveBeenCalledTimes(1);
      expect(contact.scrollIntoView).toHaveBeenCalledWith({
        block: "start",
        behavior: "instant",
      });

      device.calm.setChosen(false);
      await settle();
      const next = device.setGlide.mock.calls.length;
      expect(next).toBe(2);
      session.dispose();
      device.sections.scrollToSection("contact");
      expect(contact.scrollIntoView).toHaveBeenCalledTimes(2);
    });

    it("REQ-NAV-04 a scroll asked for while the palette is open waits for it to close, then glides once Lenis is free", async () => {
      const { device, lenis } = await withLenis();
      const about = document.createElement("section");
      about.id = "about";
      document.body.append(about);
      device.overlay.open("palette");

      expect(device.sections.scrollToSection("about")).toBe(true);
      expect(lenis.scrollTo).not.toHaveBeenCalled();
      device.overlay.close();
      await Promise.resolve();
      expect(lenis.scrollTo).toHaveBeenCalledExactlyOnceWith(about, {
        userData: { section: true },
      });
      const [started] = lenis.start.mock.invocationCallOrder;
      const [glided] = lenis.scrollTo.mock.invocationCallOrder;
      expect(started).toBeLessThan(glided ?? 0);
    });

    it("REQ-SCR-04 dispose stops listening to the overlays", async () => {
      const { device, lenis, session } = await withLenis();
      expect(device.overlayListeners.size).toBe(1);
      session.dispose();
      expect(device.overlayListeners.size).toBe(0);
      device.overlay.open("menu");
      expect(lenis.stop).not.toHaveBeenCalled();
    });
  });
});

describe("scroll to a section", () => {
  function setUp({ calm = false } = {}) {
    const overlay = createOverlayStore();
    const calmStoreFake = {
      getSnapshot: () => ({ calm, system: false, chosen: calm }),
      subscribe: vi.fn(() => () => undefined),
    };
    const scroller = createSectionScroller({ overlay, calm: calmStoreFake });
    const work = document.createElement("section");
    work.id = "work";
    work.scrollIntoView = vi.fn();
    document.body.append(work);
    return { overlay, scroller, work, calmStoreFake };
  }

  it("REQ-NAV-04 a part that is not on this page says so and moves nothing", () => {
    const { scroller, work } = setUp();
    expect(scroller.scrollToSection("contact")).toBe(false);
    expect(scroller.scrollToSection("")).toBe(false);
    expect(scroller.scrollToSection("#")).toBe(false);
    expect(work.scrollIntoView).not.toHaveBeenCalled();
  });

  it("REQ-NAV-04 REQ-SCR-02 with Lenis live the glide is Lenis's, by id or by hash", () => {
    const { scroller, work } = setUp();
    const glide = vi.fn<SectionGlide>();
    scroller.setGlide(glide);
    expect(scroller.scrollToSection("work")).toBe(true);
    expect(scroller.scrollToSection("#work")).toBe(true);
    expect(glide.mock.calls).toEqual([[work], [work]]);
    expect(work.scrollIntoView).not.toHaveBeenCalled();
  });

  it("REQ-NAV-04 with no Lenis the browser glides, and under calm it jumps, reading calm after subscribing", () => {
    const moving = setUp();
    moving.scroller.scrollToSection("work");
    expect(moving.work.scrollIntoView).toHaveBeenCalledWith({
      block: "start",
      behavior: "smooth",
    });
    document.body.replaceChildren();

    const still = setUp({ calm: true });
    still.scroller.scrollToSection("work");
    expect(still.work.scrollIntoView).toHaveBeenCalledWith({
      block: "start",
      behavior: "instant",
    });
    expect(still.calmStoreFake.subscribe).toHaveBeenCalled();
  });

  it("REQ-NAV-04 REQ-SCR-02 a glide says so on the window as it starts, Lenis's or the browser's; a jump under calm does not (D-180)", () => {
    const heard = vi.fn();
    window.addEventListener(SECTION_GLIDE_EVENT, heard);
    try {
      const lenis = setUp();
      const glide = vi.fn<SectionGlide>(() => {
        expect(heard).toHaveBeenCalledTimes(1);
      });
      lenis.scroller.setGlide(glide);
      lenis.scroller.scrollToSection("work");
      expect(glide).toHaveBeenCalledTimes(1);
      document.body.replaceChildren();

      heard.mockClear();
      const browser = setUp();
      browser.work.scrollIntoView = vi.fn(() => {
        expect(heard).toHaveBeenCalledTimes(1);
      });
      browser.scroller.scrollToSection("work");
      expect(browser.work.scrollIntoView).toHaveBeenCalledTimes(1);
      document.body.replaceChildren();

      heard.mockClear();
      const still = setUp({ calm: true });
      still.scroller.scrollToSection("work");
      expect(still.work.scrollIntoView).toHaveBeenCalledTimes(1);
      expect(heard).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener(SECTION_GLIDE_EVENT, heard);
    }
  });

  it("REQ-NAV-04 a release leaves a newer glide in place", () => {
    const { scroller, work } = setUp();
    const first = vi.fn<SectionGlide>();
    const second = vi.fn<SectionGlide>();
    const releaseFirst = scroller.setGlide(first);
    scroller.setGlide(second);
    releaseFirst();
    scroller.scrollToSection("work");
    expect(second).toHaveBeenCalledWith(work);
    expect(first).not.toHaveBeenCalled();
  });

  it("REQ-NAV-04 while an overlay is open the scroll waits for the last one to close, and a later call takes its place", async () => {
    const { overlay, scroller, work } = setUp();
    const about = document.createElement("section");
    about.id = "about";
    about.scrollIntoView = vi.fn();
    document.body.append(about);
    overlay.open("menu");

    scroller.scrollToSection("work");
    overlay.open("palette");
    scroller.scrollToSection("about");
    await Promise.resolve();
    expect(work.scrollIntoView).not.toHaveBeenCalled();
    expect(about.scrollIntoView).not.toHaveBeenCalled();

    overlay.close();
    expect(about.scrollIntoView).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(about.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(work.scrollIntoView).not.toHaveBeenCalled();
  });

  it("REQ-NAV-04 a part removed while the overlay closes is not scrolled to", async () => {
    const { overlay, scroller, work } = setUp();
    overlay.open("palette");
    scroller.scrollToSection("work");
    work.remove();
    overlay.close();
    await Promise.resolve();
    expect(work.scrollIntoView).not.toHaveBeenCalled();
  });

  describe("a browser glide cut short", () => {
    // jsdom has no scrollend and lays nothing out: the window says it has
    // one, and the page is long enough that the glide is not at its end.
    beforeEach(() => {
      Object.defineProperty(window, "onscrollend", {
        value: null,
        configurable: true,
        writable: true,
      });
      for (const root of [document.documentElement, document.body]) {
        Object.defineProperty(root, "scrollHeight", {
          value: 10_000,
          configurable: true,
        });
      }
      // Every scroller made in this file shares the one window, so a watch
      // an earlier test left open would answer this test's scrollend. A
      // visitor's press ends every watch.
      window.dispatchEvent(new Event("pointerdown"));
    });
    afterEach(() => {
      window.dispatchEvent(new Event("pointerdown"));
      Reflect.deleteProperty(window, "onscrollend");
      Reflect.deleteProperty(document.documentElement, "scrollHeight");
      Reflect.deleteProperty(document.body, "scrollHeight");
    });

    function placed(work: HTMLElement, top: () => number) {
      work.getBoundingClientRect = () => ({ top: top() }) as DOMRect;
    }
    const scrollEnd = () => window.dispatchEvent(new Event("scrollend"));

    it("REQ-NAV-01 REQ-SCR-02 is aimed again at each scrollend short of its part, up to GLIDE_RETRIES times, and left once it lands", () => {
      const { scroller, work } = setUp();
      let top = 600;
      placed(work, () => top);
      scroller.scrollToSection("work");
      expect(work.scrollIntoView).toHaveBeenCalledTimes(1);

      // Cut short near the top, as the scroll story's first refresh does.
      scrollEnd();
      expect(work.scrollIntoView).toHaveBeenCalledTimes(2);
      expect(work.scrollIntoView).toHaveBeenLastCalledWith({
        block: "start",
        behavior: "smooth",
      });

      top = GLIDE_LANDED_PX;
      scrollEnd();
      top = 600;
      scrollEnd();
      expect(work.scrollIntoView).toHaveBeenCalledTimes(2);
    });

    it("REQ-NAV-01 gives up after GLIDE_RETRIES, and says each glide on the window so the making-of's slide lets it pass", () => {
      const heard = vi.fn();
      window.addEventListener(SECTION_GLIDE_EVENT, heard);
      try {
        const { scroller, work } = setUp();
        placed(work, () => 600);
        scroller.scrollToSection("work");
        for (let i = 0; i < GLIDE_RETRIES + 2; i += 1) scrollEnd();
        expect(work.scrollIntoView).toHaveBeenCalledTimes(1 + GLIDE_RETRIES);
        expect(heard).toHaveBeenCalledTimes(1 + GLIDE_RETRIES);
      } finally {
        window.removeEventListener(SECTION_GLIDE_EVENT, heard);
      }
    });

    it("REQ-NAV-01 a glide cut before it moved fires no scrollend: two still looks short of its part aim it again, up to GLIDE_RETRIES times", () => {
      vi.useFakeTimers();
      try {
        const { scroller, work } = setUp();
        let top = 600;
        placed(work, () => top);
        scroller.scrollToSection("work");
        expect(work.scrollIntoView).toHaveBeenCalledTimes(1);

        // The page has not moved: two looks at the same place.
        vi.advanceTimersByTime(GLIDE_CHECK_MS * 2);
        expect(work.scrollIntoView).toHaveBeenCalledTimes(2);

        top = 0;
        vi.advanceTimersByTime(GLIDE_CHECK_MS * 2);
        expect(work.scrollIntoView).toHaveBeenCalledTimes(2);

        // A new glide that never lands is left once its retries are used.
        work.remove();
        const again = setUp();
        placed(again.work, () => 600);
        again.scroller.scrollToSection("work");
        vi.advanceTimersByTime(GLIDE_WATCH_MS * 2);
        expect(again.work.scrollIntoView).toHaveBeenCalledTimes(
          1 + GLIDE_RETRIES,
        );
      } finally {
        vi.useRealTimers();
      }
    });

    it("REQ-NAV-01 the watch ends after GLIDE_WATCH_MS, however long the page keeps moving", () => {
      vi.useFakeTimers();
      let y = 0;
      let isMoving = true;
      Object.defineProperty(window, "scrollY", {
        get: () => (isMoving ? (y += 1) : y),
        configurable: true,
      });
      try {
        const { scroller, work } = setUp();
        placed(work, () => 600);
        scroller.scrollToSection("work");
        vi.advanceTimersByTime(GLIDE_WATCH_MS);
        expect(work.scrollIntoView).toHaveBeenCalledTimes(1);

        // Still now, and short of its part: nothing aims it again.
        isMoving = false;
        vi.advanceTimersByTime(GLIDE_CHECK_MS * 4);
        expect(work.scrollIntoView).toHaveBeenCalledTimes(1);
      } finally {
        Object.defineProperty(window, "scrollY", {
          value: 0,
          configurable: true,
        });
        vi.useRealTimers();
      }
    });

    it("REQ-NAV-01 a browser with no scrollend still aims a glide cut short again, by its looks", () => {
      Reflect.deleteProperty(window, "onscrollend");
      vi.useFakeTimers();
      try {
        const { scroller, work } = setUp();
        placed(work, () => 600);
        scroller.scrollToSection("work");
        vi.advanceTimersByTime(GLIDE_CHECK_MS * 2);
        expect(work.scrollIntoView).toHaveBeenCalledTimes(2);
      } finally {
        vi.useRealTimers();
      }
    });

    it("REQ-SCR-02 the visitor's own wheel, touch, press or key ends the watch, so their scroll is never overridden", () => {
      for (const type of ["wheel", "touchstart", "pointerdown", "keydown"]) {
        const { scroller, work } = setUp();
        placed(work, () => 600);
        scroller.scrollToSection("work");
        window.dispatchEvent(new Event(type));
        scrollEnd();
        expect(work.scrollIntoView, type).toHaveBeenCalledTimes(1);
        document.body.replaceChildren();
      }
    });

    it("REQ-NAV-01 a newer call ends the older watch; a jump under calm and Lenis's glide set none", () => {
      const { scroller, work } = setUp();
      const about = document.createElement("section");
      about.id = "about";
      about.scrollIntoView = vi.fn();
      document.body.append(about);
      placed(work, () => 600);
      placed(about, () => 0);
      scroller.scrollToSection("work");
      scroller.scrollToSection("about");
      scrollEnd();
      expect(work.scrollIntoView).toHaveBeenCalledTimes(1);
      expect(about.scrollIntoView).toHaveBeenCalledTimes(1);
      document.body.replaceChildren();

      const still = setUp({ calm: true });
      placed(still.work, () => 600);
      still.scroller.scrollToSection("work");
      scrollEnd();
      expect(still.work.scrollIntoView).toHaveBeenCalledTimes(1);
      document.body.replaceChildren();

      const lenis = setUp();
      const glide = vi.fn<SectionGlide>();
      lenis.scroller.setGlide(glide);
      placed(lenis.work, () => 600);
      lenis.scroller.scrollToSection("work");
      scrollEnd();
      expect(glide).toHaveBeenCalledTimes(1);
      expect(lenis.work.scrollIntoView).not.toHaveBeenCalled();
    });
  });
});

describe("the wheel's steps through Lenis", () => {
  function input(
    type: string,
    deltaY: number,
    ctrlKey = false,
  ): LenisInput & { prevented: () => boolean } {
    let prevented = false;
    const event = {
      type,
      ctrlKey,
      cancelable: true,
      preventDefault: () => {
        prevented = true;
      },
    } as unknown as WheelEvent;
    return { deltaX: 0, deltaY, event, prevented: () => prevented };
  }

  afterEach(() => {
    wheelSteps.reset();
  });

  it("REQ-SCR-02 with no step a wheel input passes to Lenis as it came", () => {
    const data = input("wheel", 100);
    expect(stepWheel({ targetScroll: 500 }, data)).toBe(true);
    expect(data.deltaY).toBe(100);
    expect(data.prevented()).toBe(false);
  });

  it("REQ-SCR-02 a step that sends the page elsewhere sets the delta so Lenis's target lands there, and Lenis glides on its own", () => {
    wheelSteps.set((target, delta) => (delta > 0 ? 742 : target - delta));
    const data = input("wheel", 100);
    expect(stepWheel({ targetScroll: 500 }, data)).toBe(true);
    expect(data.deltaY).toBe(242);
    expect(data.prevented()).toBe(false);
  });

  it("REQ-SCR-02 a step that holds the page still takes the input, which goes no further", () => {
    wheelSteps.set((target) => target);
    const data = input("wheel", 12);
    expect(stepWheel({ targetScroll: 500 }, data)).toBe(false);
    expect(data.prevented()).toBe(true);
  });

  it("REQ-SCR-03 touch and a zoom with Ctrl pass as they came, step or not", () => {
    const asked = vi.fn(() => 900);
    wheelSteps.set(asked);
    for (const data of [input("touchmove", 40), input("wheel", 100, true)]) {
      expect(stepWheel({ targetScroll: 500 }, data)).toBe(true);
      expect(data.prevented()).toBe(false);
    }
    expect(asked).not.toHaveBeenCalled();
  });
});

describe("SmoothScroll", () => {
  function stubPointer(coarse: boolean) {
    const matchMedia = vi.fn(() => ({
      matches: coarse,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    vi.stubGlobal("matchMedia", matchMedia);
    return matchMedia;
  }

  function useFakeLibraries() {
    const fake = fakeModules();
    mocks.loadLenis.mockReset();
    mocks.loadScrollTrigger.mockReset();
    mocks.loadMotion.mockReset();
    mocks.loadLenis.mockResolvedValue(fake.modules.Lenis);
    mocks.loadScrollTrigger.mockResolvedValue({
      gsap: fake.modules.gsap,
      ScrollTrigger: fake.modules.ScrollTrigger,
    });
    return fake;
  }

  afterEach(() => {
    calmStore.setChosen(false);
  });

  it("REQ-SCR-03 renders nothing, creates Lenis after first content on a fine pointer, and unmount destroys it", async () => {
    const matchMedia = stubPointer(false);
    const fake = useFakeLibraries();
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(<SmoothScroll />);
    });
    expect(container.childNodes).toHaveLength(0);
    expect(matchMedia).toHaveBeenCalledWith("(pointer: coarse)");
    expect(mocks.loadLenis).not.toHaveBeenCalled();

    await passFirstContent();
    await settle();
    expect(mocks.loadLenis).toHaveBeenCalledTimes(1);
    expect(mocks.loadScrollTrigger).toHaveBeenCalledTimes(1);
    expect(fake.instances).toHaveLength(1);

    await act(async () => {
      root.unmount();
    });
    expect(fake.instances[0]?.destroy).toHaveBeenCalledTimes(1);
    expect(fake.tickerCallbacks.size).toBe(0);
  });

  it("REQ-PERF-04 the component loads GSAP and ScrollTrigger alone, never the story's loader that adds SplitText", async () => {
    stubPointer(false);
    const fake = useFakeLibraries();
    const root = createRoot(document.createElement("div"));

    await act(async () => {
      root.render(<SmoothScroll />);
    });
    await passFirstContent();
    await settle();
    expect(fake.instances).toHaveLength(1);
    expect(mocks.loadScrollTrigger).toHaveBeenCalledTimes(1);
    expect(mocks.loadMotion).not.toHaveBeenCalled();

    await act(async () => {
      root.unmount();
    });
  });

  it("REQ-SCR-03 on a coarse pointer the component loads no motion library", async () => {
    stubPointer(true);
    useFakeLibraries();
    const root = createRoot(document.createElement("div"));

    await act(async () => {
      root.render(<SmoothScroll />);
    });
    await passFirstContent();
    await settle();
    expect(mocks.loadLenis).not.toHaveBeenCalled();
    expect(mocks.loadScrollTrigger).not.toHaveBeenCalled();
    expect(mocks.loadMotion).not.toHaveBeenCalled();

    await act(async () => {
      root.unmount();
    });
  });

  it("REQ-NAV-03 REQ-NAV-04 the shared overlay store holds the component's Lenis, and the shared scroll to a section uses its glide", async () => {
    stubPointer(false);
    const fake = useFakeLibraries();
    const root = createRoot(document.createElement("div"));
    await act(async () => {
      root.render(<SmoothScroll />);
    });
    await passFirstContent();
    await settle();
    const lenis = fake.instances[0];

    overlayStore.open("palette");
    expect(lenis?.stop).toHaveBeenCalledTimes(1);
    overlayStore.close();
    expect(lenis?.start).toHaveBeenCalledTimes(1);

    const work = document.createElement("section");
    work.id = "work";
    document.body.append(work);
    expect(scrollToSection("work")).toBe(true);
    expect(lenis?.scrollTo).toHaveBeenCalledWith(work, {
      userData: { section: true },
    });

    await act(async () => {
      root.unmount();
    });
    overlayStore.open("menu");
    expect(lenis?.stop).toHaveBeenCalledTimes(1);
    overlayStore.close();
  });

  it("REQ-A11Y-04 the toggle's calm reaches the component's Lenis", async () => {
    stubPointer(false);
    const fake = useFakeLibraries();
    const root = createRoot(document.createElement("div"));
    await act(async () => {
      root.render(<SmoothScroll />);
    });
    await passFirstContent();
    await settle();

    await act(async () => {
      calmStore.setChosen(true);
    });
    expect(fake.instances[0]?.destroy).toHaveBeenCalledTimes(1);

    await act(async () => {
      root.unmount();
    });
  });
});
