import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ScrollRail } from "./scroll-rail";
import { NATIVE_SCROLLBAR_ATTRIBUTE } from "./scroll-rail-marks";

const mocks = vi.hoisted(() => ({
  pathname: "/",
  scheduled: [] as Array<{ run: () => void; isCancelled: boolean }>,
  start: vi.fn(),
  rails: [] as Array<{
    measure: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
  }>,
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
vi.mock("./scroll-rail-session", () => ({ startScrollRail: mocks.start }));

let fine = true;
const queryListeners = new Set<() => void>();
let host: HTMLElement;
let reactRoot: Root | null = null;

async function render() {
  await act(async () => {
    reactRoot ??= createRoot(host);
    reactRoot.render(<ScrollRail />);
  });
}

async function reachFirstContent() {
  await act(async () => {
    for (const entry of mocks.scheduled) {
      if (!entry.isCancelled) entry.run();
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function setPointer(next: boolean) {
  fine = next;
  await act(async () => {
    for (const listener of queryListeners) listener();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() {
      return query === "(pointer: fine)" && fine;
    },
    addEventListener: (_: string, listener: () => void) =>
      queryListeners.add(listener),
    removeEventListener: (_: string, listener: () => void) =>
      queryListeners.delete(listener),
  }));
  fine = true;
  mocks.pathname = "/";
  mocks.scheduled = [];
  mocks.rails = [];
  mocks.start.mockReset();
  mocks.start.mockImplementation(() => {
    const rail = { measure: vi.fn(), stop: vi.fn() };
    mocks.rails.push(rail);
    return rail;
  });
  host = document.createElement("div");
  document.body.append(host);
});

afterEach(async () => {
  await act(async () => reactRoot?.unmount());
  reactRoot = null;
  host.remove();
  queryListeners.clear();
  document.documentElement.removeAttribute(NATIVE_SCROLLBAR_ATTRIBUTE);
  vi.unstubAllGlobals();
});

describe("ScrollRail", () => {
  it("REQ-MOT-08 renders nothing, so the static page carries no rail", () => {
    expect(renderToStaticMarkup(<ScrollRail />)).toBe("");
  });

  it("REQ-MOT-08 REQ-PERF-04 starts the rail only after first content, on a fine pointer, once", async () => {
    await render();
    expect(mocks.start).not.toHaveBeenCalled();
    await reachFirstContent();
    expect(mocks.start).toHaveBeenCalledTimes(1);
    await render();
    expect(mocks.start).toHaveBeenCalledTimes(1);
  });

  it("REQ-MOT-08 a coarse pointer keeps the native bar; the rail comes and goes with the pointer", async () => {
    fine = false;
    await render();
    await reachFirstContent();
    expect(mocks.start).not.toHaveBeenCalled();
    await setPointer(true);
    expect(mocks.start).toHaveBeenCalledTimes(1);
    await setPointer(false);
    expect(mocks.rails[0]?.stop).toHaveBeenCalledTimes(1);
  });

  it("REQ-MOT-08 each new page is measured again, and unmounting stops the rail (REQ-SCR-04)", async () => {
    await render();
    await reachFirstContent();
    mocks.pathname = "/about";
    await render();
    expect(mocks.rails[0]?.measure).toHaveBeenCalledTimes(1);
    await act(async () => reactRoot?.unmount());
    reactRoot = null;
    expect(mocks.rails[0]?.stop).toHaveBeenCalledTimes(1);
  });

  it("REQ-MOT-08 a rail that cannot start gives the native bar back", async () => {
    mocks.start.mockImplementation(() => {
      throw new Error("no rail");
    });
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    await render();
    await reachFirstContent();
    expect(
      document.documentElement.hasAttribute(NATIVE_SCROLLBAR_ATTRIBUTE),
    ).toBe(true);
    error.mockRestore();

    // A later start that works takes it away again: never two bars.
    mocks.start.mockImplementation(() => ({ measure: vi.fn(), stop: vi.fn() }));
    await setPointer(false);
    await setPointer(true);
    expect(
      document.documentElement.hasAttribute(NATIVE_SCROLLBAR_ATTRIBUTE),
    ).toBe(false);
  });
});
