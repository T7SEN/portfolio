import { afterEach, describe, expect, it, vi } from "vitest";

import { isCoverUp, whenCoverDown } from "./cover-watch";
import { LOADER_ATTRIBUTE } from "./loader-config";

const html = document.documentElement;
// The observer's records arrive as a microtask after the change.
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  html.removeAttribute(LOADER_ATTRIBUTE);
});

describe("cover watch", () => {
  it("REQ-LOAD-01 the cover is up only while the html element says up", () => {
    expect(isCoverUp()).toBe(false);
    html.setAttribute(LOADER_ATTRIBUTE, "up");
    expect(isCoverUp()).toBe(true);
    html.setAttribute(LOADER_ATTRIBUTE, "off");
    expect(isCoverUp()).toBe(false);
  });

  it("REQ-LOAD-01 REQ-PERF-01 with no cover the work runs at once; with one it waits for the lift, runs once, and a cancel before then stops it (D-199)", async () => {
    const atOnce = vi.fn();
    whenCoverDown(atOnce);
    expect(atOnce).toHaveBeenCalledTimes(1);

    html.setAttribute(LOADER_ATTRIBUTE, "up");
    const later = vi.fn();
    whenCoverDown(later);
    await settle();
    expect(later).not.toHaveBeenCalled();
    html.setAttribute(LOADER_ATTRIBUTE, "off");
    await settle();
    expect(later).toHaveBeenCalledTimes(1);
    html.setAttribute(LOADER_ATTRIBUTE, "up");
    html.setAttribute(LOADER_ATTRIBUTE, "off");
    await settle();
    expect(later).toHaveBeenCalledTimes(1);

    html.setAttribute(LOADER_ATTRIBUTE, "up");
    const cancelled = vi.fn();
    const cancel = whenCoverDown(cancelled);
    cancel();
    html.setAttribute(LOADER_ATTRIBUTE, "off");
    await settle();
    expect(cancelled).not.toHaveBeenCalled();
  });
});
