import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { partInView, PrivacyContents, READING_LINE } from "./privacy-contents";

const PARTS = [
  { id: "analytics", label: "Analytics" },
  { id: "storage", label: "Your browser" },
  { id: "common-questions", label: "Common questions" },
];

describe("partInView", () => {
  it("REQ-PRIV-07 the part being read is the last whose top has passed the reading line; none above the first; the last at the page's end", () => {
    const screen = 1000;
    const line = screen * READING_LINE;
    const tops = (a: number, b: number, c: number) => [
      { id: "analytics", top: a },
      { id: "storage", top: b },
      { id: "common-questions", top: c },
    ];
    expect(partInView(tops(line + 1, 900, 1800), screen, false)).toBeNull();
    expect(partInView(tops(line, 900, 1800), screen, false)).toBe("analytics");
    expect(partInView(tops(-400, line - 1, 900), screen, false)).toBe(
      "storage",
    );
    expect(partInView(tops(-900, -200, 700), screen, true)).toBe(
      "common-questions",
    );
    expect(partInView([], screen, false)).toBeNull();
  });
});

describe("PrivacyContents", () => {
  let host: HTMLDivElement;
  let root: Root;
  let frames: FrameRequestCallback[];
  const tops: Record<string, number> = {};

  beforeEach(() => {
    frames = [];
    vi.stubGlobal("innerHeight", 1000);
    vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => {
      frames.push(run);
      return frames.length;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    for (const { id } of PARTS) {
      const section = document.createElement("section");
      section.id = id;
      section.getBoundingClientRect = () => ({ top: tops[id] ?? 0 }) as DOMRect;
      document.body.append(section);
    }
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    document.body.replaceChildren();
    vi.unstubAllGlobals();
  });

  const marked = () =>
    [...host.querySelectorAll("a")]
      .filter((link) => link.getAttribute("aria-current") === "location")
      .map((link) => link.textContent);

  it("REQ-PRIV-07 REQ-A11Y-02 marks the part being read with aria-current, follows the scroll, and leaves no listener behind", () => {
    Object.assign(tops, {
      analytics: 600,
      storage: 1500,
      "common-questions": 2500,
    });
    act(() =>
      root.render(<PrivacyContents name="On this page" parts={PARTS} />),
    );
    expect(host.querySelector("nav")?.getAttribute("aria-label")).toBe(
      "On this page",
    );
    expect(marked()).toEqual([]);

    Object.assign(tops, {
      analytics: -500,
      storage: 200,
      "common-questions": 1200,
    });
    act(() => {
      window.dispatchEvent(new Event("scroll"));
      for (const run of frames.splice(0)) run(0);
    });
    expect(marked()).toEqual(["Your browser"]);

    const remove = vi.spyOn(window, "removeEventListener");
    act(() => root.unmount());
    expect(remove.mock.calls.map(([type]) => type).sort()).toEqual([
      "resize",
      "scroll",
    ]);
    root = createRoot(host);
  });

  it("REQ-PRIV-07 every link is a 44 px target to its part, the mark in glow beside the parts and as a glow chip below 1024 px", () => {
    act(() =>
      root.render(<PrivacyContents name="On this page" parts={PARTS} />),
    );
    const links = [...host.querySelectorAll("a")];
    expect(links.map((link) => link.getAttribute("href"))).toEqual(
      PARTS.map(({ id }) => `#${id}`),
    );
    for (const link of links) {
      expect(link.className).toContain("min-h-11");
      expect(link.className).toContain(
        "aria-[current=location]:border-glow/60",
      );
      expect(link.className).toContain("lg:aria-[current=location]:text-glow");
    }
  });
});
