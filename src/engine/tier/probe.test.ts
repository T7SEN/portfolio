// @vitest-environment node
import { describe, expect, it } from "vitest";
import { PROBE, SCREEN_CHECK } from "../config";
import { classifyProbe, isScreenLimited, median, percentile } from "./probe";

function frames(count: number, frameMs: number): number[] {
  return Array.from({ length: count }, () => frameMs);
}

describe("median", () => {
  it("REQ-TIER-01 an odd count gives the middle value, whatever the order", () => {
    expect(median([30, 10, 20])).toBe(20);
  });

  it("REQ-TIER-01 an even count gives the mean of the middle two", () => {
    expect(median([40, 10, 30, 20])).toBe(25);
  });

  it("REQ-TIER-01 one value is its own median", () => {
    expect(median([16.7])).toBe(16.7);
  });

  it("REQ-TIER-01 an empty list has no median", () => {
    expect(median([])).toBeNaN();
  });

  it("REQ-TIER-01 the list passed in keeps its order", () => {
    const values = [30, 10, 20];

    median(values);

    expect(values).toEqual([30, 10, 20]);
  });
});

describe("percentile", () => {
  const values = [50, 10, 40, 20, 30];

  it("REQ-TIER-01 fraction 0 is the smallest value and 1 the largest", () => {
    expect(percentile(values, 0)).toBe(10);
    expect(percentile(values, 1)).toBe(50);
  });

  it("REQ-TIER-01 fraction 0.5 equals the median", () => {
    expect(percentile(values, 0.5)).toBe(median(values));
    expect(percentile([40, 10, 30, 20], 0.5)).toBe(25);
  });

  it("REQ-TIER-01 a fraction between two values interpolates", () => {
    expect(percentile(values, 0.25)).toBe(20);
    expect(percentile(values, 0.875)).toBe(45);
    expect(percentile([0, 100], 0.95)).toBeCloseTo(95, 10);
  });

  it("REQ-TIER-01 a fraction outside 0 to 1 is clamped", () => {
    expect(percentile(values, -1)).toBe(10);
    expect(percentile(values, 2)).toBe(50);
  });

  it("REQ-TIER-01 an empty list has no percentile", () => {
    expect(percentile([], 0.95)).toBeNaN();
  });

  it("REQ-TIER-01 the list passed in keeps its order", () => {
    const unsorted = [50, 10, 40];

    percentile(unsorted, 0.95);

    expect(unsorted).toEqual([50, 10, 40]);
  });
});

describe("classifyProbe", () => {
  it("REQ-TIER-01 the thresholds are a 20 ms median over at least 10 frames", () => {
    expect(PROBE.passMedianMs).toBe(20);
    expect(PROBE.minFrames).toBe(10);
  });

  it("REQ-TIER-01 an empty list is a failed probe", () => {
    expect(classifyProbe([])).toBe("failed");
  });

  it("REQ-TIER-01 one frame short of the minimum is a failed probe, however fast", () => {
    expect(classifyProbe(frames(PROBE.minFrames - 1, 4))).toBe("failed");
  });

  it("REQ-TIER-01 exactly the minimum number of fast frames passes", () => {
    expect(classifyProbe(frames(PROBE.minFrames, 4))).toBe("pass");
  });

  it("REQ-TIER-01 exactly the minimum number of slow frames is slow, not failed", () => {
    expect(classifyProbe(frames(PROBE.minFrames, 40))).toBe("slow");
  });

  it("REQ-TIER-01 a median exactly at the threshold passes", () => {
    expect(classifyProbe(frames(60, PROBE.passMedianMs))).toBe("pass");
  });

  it("REQ-TIER-01 a median just above the threshold is slow", () => {
    expect(classifyProbe(frames(60, PROBE.passMedianMs + 0.01))).toBe("slow");
  });

  it("REQ-TIER-01 an even count whose middle two average to the threshold passes", () => {
    const times = [
      ...frames(5, PROBE.passMedianMs - 1),
      ...frames(5, PROBE.passMedianMs + 1),
    ];

    expect(median(times)).toBe(PROBE.passMedianMs);
    expect(classifyProbe(times)).toBe("pass");
  });

  it("REQ-TIER-01 a few long frames do not fail a fast run", () => {
    const times = [...frames(50, 8), ...frames(10, 120)];

    expect(classifyProbe(times)).toBe("pass");
  });

  it("REQ-TIER-01 a few fast frames do not pass a slow run", () => {
    const times = [...frames(10, 8), ...frames(50, 33)];

    expect(classifyProbe(times)).toBe("slow");
  });
});

describe("isScreenLimited", () => {
  it("REQ-TIER-01 the check is half a second, and empty frames within a tenth of the field's count as the same", () => {
    expect(SCREEN_CHECK.durationMs).toBe(500);
    expect(SCREEN_CHECK.warmupMs).toBeLessThan(SCREEN_CHECK.durationMs);
    expect(SCREEN_CHECK.sameFrame).toBe(1.1);
  });

  it.each([20.8, 33.3, 41.7])(
    "REQ-TIER-01 empty frames as slow as the field's at %f ms are the screen's limit",
    (frameMs) => {
      // As many empty frames as the check has time for.
      const empty = Math.floor(
        (SCREEN_CHECK.durationMs - SCREEN_CHECK.warmupMs) / frameMs,
      );

      expect(isScreenLimited(frames(30, frameMs), frames(empty, frameMs))).toBe(
        true,
      );
    },
  );

  it("REQ-TIER-01 quick empty frames mean the field is what is slow", () => {
    expect(isScreenLimited(frames(40, 33.3), frames(24, 16.7))).toBe(false);
    expect(isScreenLimited(frames(40, 24), frames(90, 4.2))).toBe(false);
  });

  it("REQ-TIER-01 a field slower than a slow screen is slow all the same", () => {
    // A 30 Hz screen and a GPU that needs 60 ms.
    expect(isScreenLimited(frames(22, 66.7), frames(12, 33.3))).toBe(false);
  });

  it("REQ-TIER-01 the line is a tenth", () => {
    expect(isScreenLimited(frames(30, 36.6), frames(12, 33.3))).toBe(true);
    expect(isScreenLimited(frames(30, 36.7), frames(12, 33.3))).toBe(false);
  });

  it("REQ-TIER-01 a screen that is slower with no field still counts as the limit", () => {
    expect(isScreenLimited(frames(30, 24), frames(12, 33.3))).toBe(true);
  });

  it("REQ-TIER-01 a few long empty frames prove nothing", () => {
    const empty = [...frames(20, 16.7), ...frames(4, 50)];

    expect(isScreenLimited(frames(40, 33.3), empty)).toBe(false);
  });

  it("REQ-TIER-01 too few empty frames to judge leave the reading slow", () => {
    expect(isScreenLimited(frames(30, 33.3), [])).toBe(false);
    expect(
      isScreenLimited(
        frames(30, 33.3),
        frames(SCREEN_CHECK.minFrames - 1, 33.3),
      ),
    ).toBe(false);
  });
});
