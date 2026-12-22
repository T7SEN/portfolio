import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { calmStore } from "@/lib/calm-store";

import { TierSky } from "./tier-sky";

vi.mock("./after-first-content", () => ({
  afterFirstContent: (run: () => void) => {
    run();
    return () => undefined;
  },
}));

describe("TierSky", () => {
  let container: HTMLDivElement;
  let root: Root;
  let report: () => void;
  let width: number;
  const fillRect = vi.fn();
  const disconnect = vi.fn();

  beforeEach(async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    fillRect.mockClear();
    disconnect.mockClear();
    width = 1280;
    report = () => undefined;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          report = callback;
        }
        observe() {}
        disconnect = disconnect;
      },
    );
    vi.spyOn(
      HTMLCanvasElement.prototype,
      "clientWidth",
      "get",
    ).mockImplementation(() => width);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
      () =>
        ({
          setTransform: () => undefined,
          fillRect,
          beginPath: () => undefined,
          arc: () => undefined,
          fill: () => undefined,
        }) as never,
    );
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => {
      root.render(<TierSky />);
    });
    await vi.waitFor(() => {
      expect(vi.getTimerCount()).toBe(1);
    });
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    calmStore.setChosen(false);
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  it("REQ-TIER-03 REQ-MOT-03 the sky is drawn as its box is reported and each minute, never while the field's wrapper hides it, and afresh once it shows again", () => {
    report();
    expect(fillRect).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60_000);
    expect(fillRect).toHaveBeenCalledTimes(2);

    // Hidden on a page without the field: no box, so nothing is drawn.
    width = 0;
    report();
    vi.advanceTimersByTime(120_000);
    expect(fillRect).toHaveBeenCalledTimes(2);

    width = 1280;
    report();
    expect(fillRect).toHaveBeenCalledTimes(3);
  });

  it("REQ-A11Y-03 REQ-ENG-07 calm keeps the still it has, and leaving stops the timer and the observer", async () => {
    report();
    calmStore.setChosen(true);
    vi.advanceTimersByTime(60_000);
    expect(fillRect).toHaveBeenCalledTimes(1);
    await act(async () => {
      root.render(null);
    });
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
