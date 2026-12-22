import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { tierStore } from "@/lib/tier-store";

import { CarryIsland } from "./carry-island";

const mocks = vi.hoisted(() => ({
  pathname: "/work/coup-online",
  stops: [] as Array<ReturnType<typeof vi.fn>>,
  watchReform: vi.fn(),
  loadMeasure: vi.fn(),
}));

vi.mock("next/navigation", () => ({ usePathname: () => mocks.pathname }));
vi.mock("./carry-reform", () => ({
  watchReform: mocks.watchReform,
  loadMeasure: mocks.loadMeasure,
}));

describe("CarryIsland", () => {
  let container: HTMLDivElement;
  let root: Root;

  async function render() {
    await act(async () => {
      root.render(<CarryIsland />);
    });
  }

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    mocks.pathname = "/work/coup-online";
    mocks.stops.length = 0;
    mocks.watchReform.mockReset();
    mocks.watchReform.mockImplementation(() => {
      const stop = vi.fn();
      mocks.stops.push(stop);
      return stop;
    });
    mocks.loadMeasure.mockReset();
    mocks.loadMeasure.mockResolvedValue({});
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    tierStore.reset();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  it("REQ-MOT-02 REQ-CNT-01 renders nothing, in the static HTML too", () => {
    expect(renderToStaticMarkup(<CarryIsland />)).toBe("");
  });

  it("REQ-MOT-02 REQ-ENG-07 watches each route for the re-form and stops on the next one and on unmount", async () => {
    await render();
    expect(container.childNodes).toHaveLength(0);
    expect(mocks.watchReform).toHaveBeenCalledExactlyOnceWith(
      "/work/coup-online",
    );

    mocks.pathname = "/work";
    await render();
    expect(mocks.stops[0]).toHaveBeenCalledTimes(1);
    expect(mocks.watchReform).toHaveBeenLastCalledWith("/work");

    await act(async () => {
      root.unmount();
    });
    expect(mocks.stops[1]).toHaveBeenCalledTimes(1);
    root = createRoot(container);
  });

  it("REQ-MOT-02 REQ-PERF-04 the measure's code loads only once a live field has drawn, never for tier 3 or a field not yet drawn", async () => {
    mocks.pathname = "/";
    await render();
    expect(mocks.loadMeasure).not.toHaveBeenCalled();

    await act(async () => {
      tierStore.apply({ type: "tierChosen", tier: 3, reason: "save-data" });
      tierStore.apply({ type: "ready", tier: 3, particles: 0 });
    });
    expect(mocks.loadMeasure).not.toHaveBeenCalled();

    await act(async () => {
      tierStore.apply({ type: "tierChosen", tier: 2, reason: "forced" });
    });
    expect(mocks.loadMeasure).not.toHaveBeenCalled();
    await act(async () => {
      tierStore.apply({ type: "ready", tier: 2, particles: 250_000 });
    });
    expect(mocks.loadMeasure).toHaveBeenCalledTimes(1);
  });

  it("REQ-MOT-02 a measure that fails to load is left for its next ask, with no unhandled rejection", async () => {
    mocks.loadMeasure.mockRejectedValue(new Error("chunk failed"));
    await act(async () => {
      tierStore.apply({ type: "tierChosen", tier: 1, reason: "probe-pass" });
      tierStore.apply({ type: "ready", tier: 1, particles: 1_000_000 });
    });
    await render();
    expect(mocks.loadMeasure).toHaveBeenCalledTimes(1);
  });
});
