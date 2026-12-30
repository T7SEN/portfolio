import { afterEach, describe, expect, it, vi } from "vitest";

import { skyCovers } from "./contact-sky-covers";

afterEach(() => {
  vi.restoreAllMocks();
  Object.assign(window, { scrollY: 0 });
  document.body.replaceChildren();
});

describe("what stands in front of the contact sky", () => {
  it.each([
    ["shown", ""],
    ["hidden, on tier 3", "hidden"],
  ])(
    "REQ-SCR-08 the panel and the page's text, from the plates' own places as the page scrolls, with their layer %s",
    (_, hidden) => {
      document.body.innerHTML = `<section><div data-stage="contact"></div></section>
        <div data-part="veil-plates" ${hidden}>
          <div style="top: 5000px; left: 40px; width: 300px; height: 60px"></div>
          <div style="top: 5200px; left: 40px; width: 500px; height: 40px"></div>
        </div>`;
      const section = document.querySelector("section")!;
      const panel = { left: 700, top: 100, right: 1200, bottom: 700 };
      vi.spyOn(
        section.firstElementChild!,
        "getBoundingClientRect",
      ).mockReturnValue(panel as DOMRect);
      Object.assign(window, { scrollY: 4900 });
      expect(skyCovers(section)).toEqual([
        panel,
        // A plate reaches 16 px past its words on every side.
        { left: 56, top: 116, right: 324, bottom: 144 },
        { left: 56, top: 316, right: 524, bottom: 324 },
      ]);
    },
  );

  it("REQ-SCR-08 REQ-NAV-02 the bar's strip along the top, the same whether the bar is there or out of the way", () => {
    document.body.innerHTML = `<header data-part="site-bar" data-live style="top: -20px"></header><section></section>`;
    const bar = document.querySelector("header")!;
    vi.spyOn(bar, "offsetHeight", "get").mockReturnValue(100);
    vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(
      1280,
    );
    const strip = { left: 0, top: 0, right: 1280, bottom: 60 };
    const section = document.querySelector("section")!;
    expect(skyCovers(section)).toEqual([strip]);
    bar.setAttribute("data-away", "");
    expect(skyCovers(section)).toEqual([strip]);
    // With no script holding it, it scrolls away with the page.
    bar.removeAttribute("data-live");
    expect(skyCovers(section)).toEqual([]);
  });
});
