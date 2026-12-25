import { describe, expect, it } from "vitest";

import { partInView, READING_LINE } from "./part-in-view";

describe("partInView", () => {
  it("REQ-PRIV-07 REQ-CNT-03 the part being read is the last whose top has passed the reading line; none above the first; the last at the page's end", () => {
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
