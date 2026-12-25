import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hasPageReveals, PageReveals } from "./page-reveals";

const mocks = vi.hoisted(() => ({
  pathname: "/work",
  scheduled: [] as Array<{ run: () => void; isCancelled: boolean }>,
  loadMotion: vi.fn(),
  startReveals: vi.fn(),
  stops: [] as Array<ReturnType<typeof vi.fn>>,
}));

vi.mock("next/navigation", () => ({ usePathname: () => mocks.pathname }));
vi.mock("@/components/engine/after-first-content", () => ({
  afterFirstContent: (run: () => void) => {
    const entry = { run, isCancelled: false };
    mocks.scheduled.push(entry);
    return () => {
      entry.isCancelled = true;
    };
  },
}));
vi.mock("@/lib/load-motion", () => ({ loadMotion: mocks.loadMotion }));
vi.mock("./page-reveals-session", () => ({
  startReveals: mocks.startReveals,
}));

const MOTION = { gsap: "gsap", ScrollTrigger: "st", SplitText: "split" };

let main: HTMLElement;
let host: HTMLElement;
let reactRoot: Root | null = null;

async function render() {
  await act(async () => {
    reactRoot ??= createRoot(host);
    reactRoot.render(<PageReveals />);
  });
}

async function moveTo(pathname: string) {
  mocks.pathname = pathname;
  await render();
}

/** Runs the work waiting for first content, then lets its imports settle. */
async function reachFirstContent() {
  await act(async () => {
    for (const entry of mocks.scheduled) {
      if (!entry.isCancelled) entry.run();
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.pathname = "/work";
  mocks.scheduled.length = 0;
  mocks.stops.length = 0;
  mocks.loadMotion.mockReset().mockResolvedValue(MOTION);
  mocks.startReveals.mockReset().mockImplementation(() => {
    const stop = vi.fn();
    mocks.stops.push(stop);
    return stop;
  });
  main = document.createElement("main");
  main.id = "main";
  host = document.createElement("div");
  document.body.append(main, host);
});

afterEach(async () => {
  const current = reactRoot;
  reactRoot = null;
  await act(async () => {
    current?.unmount();
  });
  main.remove();
  host.remove();
  vi.unstubAllGlobals();
});

describe("PageReveals", () => {
  it("REQ-MOT-05 REQ-CNT-01 renders nothing of its own", () => {
    expect(renderToStaticMarkup(<PageReveals />)).toBe("");
  });

  it("REQ-MOT-05 runs on every page but the home page, whose story reveals its own titles", () => {
    expect(hasPageReveals("/")).toBe(false);
    for (const route of [
      "/work",
      "/work/coup-online",
      "/about",
      "/contact",
      "/privacy",
      "/v1",
    ]) {
      expect(hasPageReveals(route)).toBe(true);
    }
  });

  it("REQ-MOT-05 REQ-PERF-04 loads nothing before first content, then starts on the page's main", async () => {
    await render();
    expect(mocks.loadMotion).not.toHaveBeenCalled();
    expect(mocks.scheduled).toHaveLength(1);
    await reachFirstContent();
    expect(mocks.loadMotion).toHaveBeenCalledTimes(1);
    expect(mocks.startReveals).toHaveBeenCalledWith(MOTION, { root: main });
  });

  it("REQ-MOT-05 schedules nothing on the home page", async () => {
    mocks.pathname = "/";
    await render();
    expect(mocks.scheduled).toHaveLength(0);
  });

  it("REQ-MOT-05 REQ-SCR-04 a route change tears the reveals down and starts them again for the new page; home gets none", async () => {
    await render();
    await reachFirstContent();
    expect(mocks.stops).toHaveLength(1);

    await moveTo("/about");
    expect(mocks.stops[0]).toHaveBeenCalledTimes(1);
    await reachFirstContent();
    expect(mocks.startReveals).toHaveBeenCalledTimes(2);

    await moveTo("/");
    expect(mocks.stops[1]).toHaveBeenCalledTimes(1);
    await reachFirstContent();
    expect(mocks.startReveals).toHaveBeenCalledTimes(2);
  });

  it("REQ-MOT-05 REQ-SCR-04 leaving before first content cancels the wait, and a load that ends after leaving starts nothing", async () => {
    await render();
    await moveTo("/");
    expect(mocks.scheduled[0]?.isCancelled).toBe(true);

    let resolve: (motion: typeof MOTION) => void = () => undefined;
    mocks.loadMotion.mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    await moveTo("/contact");
    await act(async () => {
      mocks.scheduled[1]?.run();
    });
    await moveTo("/");
    await act(async () => {
      resolve(MOTION);
      await new Promise((done) => setTimeout(done, 0));
    });
    expect(mocks.startReveals).not.toHaveBeenCalled();
  });

  it("REQ-MOT-05 REQ-CNT-01 a reveal that cannot start leaves the page as it is", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.startReveals.mockImplementation(() => {
      throw new Error("no reveals");
    });
    main.innerHTML = "<h2>A part</h2><p>Its words</p>";
    const before = main.outerHTML;
    await render();
    await reachFirstContent();
    expect(mocks.startReveals).toHaveBeenCalledTimes(1);
    expect(main.outerHTML).toBe(before);
    expect(error).toHaveBeenCalledWith(
      "reveals: failed to start",
      expect.any(Error),
    );
    error.mockRestore();
  });
});
