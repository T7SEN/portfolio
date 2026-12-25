import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { startBackPlace } from "./back-place";

describe("Back to the place a page was left at", () => {
  let key = "";
  let frames: FrameRequestCallback[] = [];
  const scrollTo = vi.fn();
  const flush = () => frames.splice(0).forEach((run) => run(0));
  const scrolledTo = (top: number) => {
    Object.assign(window, { scrollY: top });
    window.dispatchEvent(new Event("scroll"));
  };

  beforeEach(() => {
    frames = [];
    scrollTo.mockClear();
    vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) =>
      frames.push(run),
    );
    vi.stubGlobal("cancelAnimationFrame", () => {
      frames = [];
    });
    Object.assign(window, {
      navigation: Object.defineProperty(new EventTarget(), "currentEntry", {
        get: () => ({ key }),
      }),
      scrollTo,
      scrollY: 0,
    });
    window.history.replaceState(null, "", "/work/coup-online#results");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(window, "navigation");
    Object.assign(window, { scrollY: 0 });
    window.history.replaceState(null, "", "/");
  });

  it("REQ-NAV-06 goes to the place at once and again on the next frame, over the part the address names", () => {
    key = "study";
    const stop = startBackPlace(window);
    scrolledTo(5887);
    // The move away: the address goes first, then the new page's top.
    window.history.replaceState(null, "", "/privacy");
    scrolledTo(0);
    stop();
    expect(scrollTo).not.toHaveBeenCalled();

    window.history.replaceState(null, "", "/work/coup-online#results");
    const back = startBackPlace(window);
    flush();
    back();
    expect(scrollTo.mock.calls).toEqual([
      [{ top: 5887, behavior: "instant" }],
      [{ top: 5887, behavior: "instant" }],
    ]);
  });

  it("REQ-NAV-06 writes a step a plain link to a part made again, for the router to put its own state in, and no other step", () => {
    const stop = startBackPlace(window);
    const replace = vi.spyOn(window.history, "replaceState");
    window.dispatchEvent(new Event("hashchange"));
    expect(replace).toHaveBeenCalledWith(null, "", window.location.href);
    replace.mockClear();
    vi.spyOn(window.history, "state", "get").mockReturnValue({ __NA: true });
    window.dispatchEvent(new Event("hashchange"));
    stop();
    vi.spyOn(window.history, "state", "get").mockReturnValue(null);
    window.dispatchEvent(new Event("hashchange"));
    expect(replace).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it("REQ-NAV-06 a second press on the same part's link, where Firefox empties the step with no hashchange and no popstate, is written again once", () => {
    vi.useFakeTimers();
    const navigation = Reflect.get(window, "navigation") as EventTarget;
    const changed = () =>
      navigation.dispatchEvent(new Event("currententrychange"));
    const stop = startBackPlace(window);
    // As a browser does, the write itself changes the entry again.
    const replace = vi
      .spyOn(window.history, "replaceState")
      .mockImplementation(changed);
    changed();
    vi.runAllTimers();
    expect(replace.mock.calls).toEqual([[null, "", window.location.href]]);
    replace.mockClear();
    changed();
    stop();
    changed();
    vi.runAllTimers();
    expect(replace).not.toHaveBeenCalled();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("REQ-NAV-06 a new visit to the same address starts where the browser puts it", () => {
    key = "another";
    startBackPlace(window)();
    flush();
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("REQ-NAV-06 REQ-ENG-07 after the teardown nothing is kept or gone to", () => {
    key = "gone";
    startBackPlace(window)();
    scrolledTo(700);
    startBackPlace(window)();
    flush();
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
