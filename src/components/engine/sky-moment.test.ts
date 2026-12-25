import { describe, expect, it } from "vitest";

import { createSkyMoment } from "./sky-moment";

describe("the contact sky's moment", () => {
  it("REQ-SCR-08 REQ-A11Y-03 is now, holds the moment calm began for as long as calm is on, and is now again after", () => {
    let now = 1_000;
    const moment = createSkyMoment(() => now);
    expect(moment(false)).toBe(1_000);
    now = 2_000;
    expect(moment(true)).toBe(2_000);
    now = 1_800_000;
    expect(moment(true)).toBe(2_000);
    expect(moment(false)).toBe(1_800_000);
    now = 1_900_000;
    expect(moment(true)).toBe(1_900_000);
  });
});
