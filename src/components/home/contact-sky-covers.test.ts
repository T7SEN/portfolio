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
});
