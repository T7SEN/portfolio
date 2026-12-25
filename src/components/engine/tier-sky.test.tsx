import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as maths from "@/engine/sky/sky";
import { calmStore } from "@/lib/calm-store";
import { colors } from "@/tokens/colors";

import { skyMoment } from "./sky-moment";
import { TierSky } from "./tier-sky";

vi.mock("./after-first-content", () => ({
  afterFirstContent: (run: () => void) => {
    run();
    return () => undefined;
  },
}));

/** The moments the still was drawn for, in ms. */
const drawnAt: number[] = [];
vi.mock("@/engine/sky/sky", async (original) => {
  const real = await original<typeof maths>();
  return {
    ...real,
    placeSky: (...given: Parameters<typeof real.placeSky>) => {
      drawnAt.push(given[1]);
      return real.placeSky(...given);
    },
  };
});

describe("TierSky", () => {
  let container: HTMLDivElement;
  let root: Root;
  let report: () => void;
  let width: number;
  let fills: Set<string>;
  const fillRect = vi.fn();
  const disconnect = vi.fn();

  beforeEach(async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    fills = new Set();
    drawnAt.length = 0;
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
          set fillStyle(colour: string) {
            fills.add(colour);
          },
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

  it("REQ-A11Y-06 REQ-TIER-03 no star is drawn brighter than the glow token, so the text over the still keeps its contrast", () => {
    vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(
      1280,
    );
    // A January evening: Sirius, Canopus and Orion are up.
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-01-15T18:00:00Z"));
    report();
    expect([...fills].sort()).toEqual(
      [colors.void, colors.violet, colors.glow].sort(),
    );
  });

  it("REQ-SCR-08 REQ-A11Y-03 calm holds the still's moment through a resize, the one the names keep, and the still is drawn for now once calm ends", () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1_800_000_000_000);
    report();
    now.mockReturnValue(1_800_000_020_000);
    calmStore.setChosen(true);
    now.mockReturnValue(1_800_001_800_000);
    report();
    expect(drawnAt.at(-1)).toBe(1_800_000_020_000);
    expect(skyMoment(true)).toBe(1_800_000_020_000);

    calmStore.setChosen(false);
    expect(drawnAt.at(-1)).toBe(1_800_001_800_000);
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
