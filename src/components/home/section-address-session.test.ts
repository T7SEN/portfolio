import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LOADER_ATTRIBUTE } from "@/components/loader/loader-config";

import { pageLeave } from "@/lib/page-leave";

import {
  ADDRESS_LINE,
  LINE_SHARE,
  startSectionAddress,
} from "./section-address-session";

class FakeObserver {
  static last: FakeObserver | null = null;
  readonly targets: Element[] = [];
  disconnected = false;

  constructor(
    readonly callback: IntersectionObserverCallback,
    readonly options?: IntersectionObserverInit,
  ) {
    FakeObserver.last = this;
  }

  observe(target: Element) {
    this.targets.push(target);
  }

  disconnect() {
    this.disconnected = true;
  }
}

type Place = "across" | "above" | "below";

function view() {
  const win = document.defaultView;
  if (win === null) throw new Error("jsdom has no window");
  return win;
}

function observer(): FakeObserver {
  const last = FakeObserver.last;
  if (last === null) throw new Error("no observer");
  return last;
}

function chapter(id: string): Element {
  const found = document.querySelector(
    id === "" ? '[data-chapter="hero"]' : `#${id}`,
  );
  if (found === null) throw new Error(`no chapter ${id}`);
  return found;
}

// Moves these chapters on the screen, as their boxes say, without a report:
// across the line, wholly above it, or wholly below it.
function place(places: Record<string, Place>) {
  const line = view().innerHeight * LINE_SHARE;
  for (const [id, where] of Object.entries(places)) {
    const top =
      where === "across"
        ? line - 100
        : where === "above"
          ? line - 900
          : line + 100;
    const bottom = where === "above" ? line - 10 : top + 600;
    vi.spyOn(chapter(id), "getBoundingClientRect").mockReturnValue({
      top,
      bottom,
    } as DOMRect);
  }
}

// What the observer reports for these chapters, as a browser would: their
// boxes move, then the report arrives.
function report(places: Record<string, Place>) {
  place(places);
  const entries = Object.keys(places).map((id) => ({
    target: chapter(id),
    isIntersecting: places[id] === "across",
  }));
  observer().callback(
    entries as unknown as IntersectionObserverEntry[],
    observer() as unknown as IntersectionObserver,
  );
}

let frames: FrameRequestCallback[] = [];
const original = {
  observer: view().IntersectionObserver,
  frame: view().requestAnimationFrame,
  cancel: view().cancelAnimationFrame,
};

function flushFrames() {
  for (let i = 0; i < 2; i += 1) {
    const due = frames;
    frames = [];
    for (const callback of due) callback(0);
  }
}

function scroll() {
  view().dispatchEvent(new Event("scroll"));
}

const address = () => `${view().location.pathname}${view().location.hash}`;

beforeEach(() => {
  document.body.innerHTML = `<main>
    <section data-chapter="hero"></section>
    <section id="field" data-chapter="bloom"></section>
    <section id="work" data-chapter="work"></section>
    <section id="making-of" data-chapter="making-of"></section>
    <section id="about" data-chapter="about"></section>
    <section id="contact" data-chapter="contact"></section>
  </main><footer></footer>`;
  view().history.replaceState(null, "", "/");
  document.documentElement.removeAttribute(LOADER_ATTRIBUTE);
  FakeObserver.last = null;
  frames = [];
  Object.assign(view(), {
    IntersectionObserver: FakeObserver,
    requestAnimationFrame: (callback: FrameRequestCallback) => {
      frames.push(callback);
      return frames.length;
    },
    cancelAnimationFrame: () => undefined,
  });
  // The page as it loads: the hero across the line, the rest below.
  place({
    "": "across",
    field: "below",
    work: "below",
    "making-of": "below",
    about: "below",
    contact: "below",
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  Object.assign(view(), {
    IntersectionObserver: original.observer,
    requestAnimationFrame: original.frame,
    cancelAnimationFrame: original.cancel,
  });
  document.body.innerHTML = "";
  document.documentElement.removeAttribute(LOADER_ATTRIBUTE);
  view().history.replaceState(null, "", "/");
});

describe("startSectionAddress, the home page's address per chapter", () => {
  it("REQ-NAV-06 watches every chapter, the hero included, across a band just above the middle of the screen", () => {
    const stop = startSectionAddress();
    expect(observer().targets.map((target) => target.id)).toEqual([
      "",
      "field",
      "work",
      "making-of",
      "about",
      "contact",
    ]);
    expect(observer().options?.rootMargin).toBe(ADDRESS_LINE);
    // The margins cut the screen to the band: from the top, and from the
    // bottom up to where reading() has the line.
    const [top = 0, , bottom = 0] = ADDRESS_LINE.split(" ").map(
      (margin) => -Number.parseFloat(margin) / 100,
    );
    expect(1 - bottom).toBeCloseTo(LINE_SHARE, 6);
    expect(LINE_SHARE).toBeGreaterThan(0.4);
    expect(LINE_SHARE).toBeLessThanOrEqual(0.5);
    expect(LINE_SHARE - top).toBeGreaterThan(0);
    expect(LINE_SHARE - top).toBeLessThanOrEqual(0.02);
    stop();
  });

  it("REQ-NAV-06 once the page scrolls, the chapter across the line names the address, and the hero's is the plain /", () => {
    const stop = startSectionAddress();
    report({ "": "across" });
    scroll();
    flushFrames();
    expect(address()).toBe("/");

    report({ "": "above", field: "across" });
    expect(address()).toBe("/#field");
    report({ field: "above", work: "across" });
    expect(address()).toBe("/#work");
    report({ work: "above", "making-of": "across" });
    expect(address()).toBe("/#making-of");
    report({ "making-of": "above", about: "across" });
    expect(address()).toBe("/#about");
    report({ about: "above", contact: "across" });
    expect(address()).toBe("/#contact");

    // Back up to the top.
    report({ contact: "below", about: "below", "making-of": "below" });
    report({ work: "below", field: "below", "": "across" });
    expect(address()).toBe("/");
    stop();
  });

  it("REQ-NAV-06 the footer keeps the last chapter's address; of two chapters across the band the later one names it", () => {
    const stop = startSectionAddress();
    scroll();
    report({ about: "across", contact: "across" });
    expect(address()).toBe("/#contact");
    report({ about: "above", contact: "above" });
    expect(address()).toBe("/#contact");
    stop();
  });

  it("REQ-NAV-06 a jump past the line with the footer over it names the last chapter, though only the hero was reported", () => {
    const stop = startSectionAddress();
    scroll();
    flushFrames();
    expect(address()).toBe("/");
    // End from the top: every chapter goes above the line in one frame, and
    // only the hero, which leaves the band, gets a report.
    place({
      field: "above",
      work: "above",
      "making-of": "above",
      about: "above",
      contact: "above",
    });
    report({ "": "above" });
    expect(address()).toBe("/#contact");
    // Home again: the hero comes back across.
    place({
      field: "below",
      work: "below",
      "making-of": "below",
      about: "below",
      contact: "below",
    });
    report({ "": "across" });
    expect(address()).toBe("/");
    stop();
  });

  it("REQ-NAV-06 replaces the address, never pushes one, writes each address once and keeps the query", () => {
    view().history.replaceState(null, "", "/?ref=a");
    const push = vi.spyOn(view().history, "pushState");
    const replace = vi.spyOn(view().history, "replaceState");
    const length = view().history.length;
    const stop = startSectionAddress();
    scroll();
    report({ work: "across" });
    report({ work: "across" });
    flushFrames();
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith(null, "", expect.any(URL));
    expect(`${view().location.search}${view().location.hash}`).toBe(
      "?ref=a#work",
    );
    expect(push).not.toHaveBeenCalled();
    expect(view().history.length).toBe(length);
    stop();
    push.mockRestore();
    replace.mockRestore();
  });

  it("REQ-NAV-06 writes nothing before the page scrolls, so a link into the page keeps its address while it sits at the top", () => {
    view().history.replaceState(null, "", "/#about");
    const stop = startSectionAddress();
    report({ "": "across" });
    flushFrames();
    expect(address()).toBe("/#about");

    // The page goes to its part (the browser's jump, or the cover's lift).
    scroll();
    report({ "": "above", about: "across" });
    flushFrames();
    expect(address()).toBe("/#about");
    stop();
  });

  it("REQ-NAV-06 a scroll that moves no chapter across the line still writes, two frames on", () => {
    view().history.replaceState(null, "", "/#contact");
    const stop = startSectionAddress();
    report({ "": "across" });
    scroll();
    expect(address()).toBe("/#contact");
    flushFrames();
    expect(address()).toBe("/");
    stop();
  });

  it("REQ-NAV-06 REQ-LOAD-01 under the loader's cover a scroll arms nothing, and a cover brought back disarms it until the page scrolls again", () => {
    view().history.replaceState(null, "", "/#work");
    document.documentElement.setAttribute(LOADER_ATTRIBUTE, "up");
    const stop = startSectionAddress();
    report({ "": "across" });
    scroll();
    flushFrames();
    expect(address()).toBe("/#work");

    // The cover lifts and the page goes to its part.
    document.documentElement.setAttribute(LOADER_ATTRIBUTE, "done");
    scroll();
    report({ "": "above", work: "across" });
    flushFrames();
    expect(address()).toBe("/#work");

    document.documentElement.setAttribute(LOADER_ATTRIBUTE, "up");
    report({ work: "below", "": "across" });
    expect(address()).toBe("/#work");
    document.documentElement.setAttribute(LOADER_ATTRIBUTE, "done");
    report({ "": "across" });
    expect(address()).toBe("/#work");
    scroll();
    flushFrames();
    expect(address()).toBe("/");
    stop();
  });

  it("REQ-NAV-06 writes nothing once a move has changed the page's path", () => {
    const stop = startSectionAddress();
    scroll();
    report({ work: "across" });
    expect(address()).toBe("/#work");
    view().history.replaceState(null, "", "/about");
    report({ work: "above", about: "across" });
    expect(address()).toBe("/about");
    stop();
  });

  it("REQ-NAV-06 REQ-NAV-01 while a move to another page is under way it writes nothing, since the router would drop the move for the new address", () => {
    const stop = startSectionAddress();
    scroll();
    flushFrames();
    pageLeave.begin("/privacy");
    report({ "": "above", field: "across" });
    expect(address()).toBe("/");
    // Back before the page arrived: the visitor stays, and so does the rule.
    view().dispatchEvent(new PopStateEvent("popstate"));
    report({ field: "above", work: "across" });
    expect(address()).toBe("/#work");
    stop();
  });

  it("REQ-NAV-06 a page the browser kept whole and shows again follows its chapters, though a move away had begun on it", () => {
    const stop = startSectionAddress();
    scroll();
    flushFrames();
    pageLeave.begin("/privacy");
    // The new page was loaded in full; Back shows this one as it was, with
    // no popstate and nothing mounted again.
    view().dispatchEvent(new Event("pageshow"));
    report({ "": "above", field: "across" });
    expect(address()).toBe("/#field");
    stop();
  });

  it("REQ-NAV-06 a press on the home link takes back a move under way, and the address follows the chapters again", () => {
    const stop = startSectionAddress();
    scroll();
    flushFrames();
    pageLeave.begin("/privacy");
    pageLeave.begin("/");
    report({ "": "above", field: "across" });
    expect(address()).toBe("/#field");
    stop();
  });

  it("REQ-NAV-06 a link to the page itself holds nothing back, and a page come back to starts afresh", () => {
    const stop = startSectionAddress();
    scroll();
    flushFrames();
    pageLeave.begin("/#work");
    report({ "": "above", field: "across" });
    expect(address()).toBe("/#field");
    pageLeave.begin("/work");
    stop();

    const again = startSectionAddress();
    scroll();
    flushFrames();
    report({ field: "above", work: "across" });
    expect(address()).toBe("/#work");
    again();
  });

  describe("the place a history step was left at", () => {
    let key = "";
    let scrollTo: ReturnType<typeof vi.fn>;

    /** The page at a scroll position, with the scroll that says so. */
    function scrolledTo(y: number) {
      Object.assign(view(), { scrollY: y });
      scroll();
    }

    beforeEach(() => {
      scrollTo = vi.fn();
      Object.assign(view(), {
        navigation: Object.defineProperty(new EventTarget(), "currentEntry", {
          get: () => ({ key }),
        }),
        scrollTo,
        scrollY: 0,
      });
    });

    afterEach(() => {
      Reflect.deleteProperty(view(), "navigation");
      Object.assign(view(), { scrollY: 0 });
    });

    it("REQ-NAV-06 Back to the page goes to the place it was left at, again once the browser has gone to the address's part; a new visit does not", () => {
      key = "first";
      startSectionAddress()();
      expect(scrollTo).not.toHaveBeenCalled();
      const stop = startSectionAddress();
      scrolledTo(3472);
      report({ work: "across" });
      expect(address()).toBe("/#work");
      // The move away: the address goes first, then the new page's top.
      view().history.replaceState(null, "", "/work/coup-online");
      scrolledTo(0);
      stop();

      // A link to the home page is a step of its own: it stays at its top.
      view().history.replaceState(null, "", "/");
      key = "second";
      startSectionAddress()();
      flushFrames();
      expect(scrollTo).not.toHaveBeenCalled();

      // Back to the first step.
      view().history.replaceState(null, "", "/#work");
      key = "first";
      const back = startSectionAddress();
      expect(scrollTo).toHaveBeenLastCalledWith({
        top: 3472,
        behavior: "instant",
      });
      // Chromium goes to the part the address names after the page is drawn.
      scrolledTo(2560);
      flushFrames();
      expect(scrollTo).toHaveBeenCalledTimes(2);
      expect(scrollTo).toHaveBeenLastCalledWith({
        top: 3472,
        behavior: "instant",
      });
      back();
    });

    it("REQ-NAV-06 REQ-LOAD-01 under the loader's cover, which holds the page at the top, no place is kept or gone to", () => {
      key = "covered";
      const stop = startSectionAddress();
      scrolledTo(900);
      stop();
      document.documentElement.setAttribute(LOADER_ATTRIBUTE, "up");
      const covered = startSectionAddress();
      scrolledTo(0);
      flushFrames();
      expect(scrollTo).not.toHaveBeenCalled();
      covered();
      document.documentElement.removeAttribute(LOADER_ATTRIBUTE);
      startSectionAddress()();
      expect(scrollTo).toHaveBeenLastCalledWith({
        top: 900,
        behavior: "instant",
      });
    });

    it("REQ-NAV-06 a browser with no Navigation API keeps its own way back", () => {
      Reflect.deleteProperty(view(), "navigation");
      const stop = startSectionAddress();
      scrolledTo(3472);
      stop();
      startSectionAddress()();
      flushFrames();
      expect(scrollTo).not.toHaveBeenCalled();
    });
  });

  it("REQ-NAV-06 REQ-ENG-07 the teardown stops the observer and the scroll listener", () => {
    const stop = startSectionAddress();
    stop();
    expect(observer().disconnected).toBe(true);
    scroll();
    expect(frames).toHaveLength(0);
  });

  it("REQ-NAV-06 with no IntersectionObserver or no chapters it does nothing", () => {
    Object.assign(view(), { IntersectionObserver: undefined });
    const replace = vi.spyOn(view().history, "replaceState");
    startSectionAddress()();
    Object.assign(view(), { IntersectionObserver: FakeObserver });
    document.body.innerHTML = "<main></main>";
    startSectionAddress()();
    expect(FakeObserver.last).toBeNull();
    expect(replace).not.toHaveBeenCalled();
    replace.mockRestore();
  });
});
