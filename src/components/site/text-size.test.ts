import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SMALLEST_PX = 12;
const SIZE = /text-\[(\d*\.?\d+)(rem|px)\]/g;

describe("the smallest text", () => {
  it("REQ-A11Y-06 no component sets its words below 12 px", () => {
    const root = join(process.cwd(), "src");
    const files = readdirSync(root, { recursive: true, encoding: "utf8" })
      .filter((file) => /\.tsx?$/.test(file) && !file.includes(".test."))
      .map((file) => join(root, file));
    expect(files.length).toBeGreaterThan(50);
    const small = files.flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(SIZE)]
        .filter(([, size, unit]) => {
          const px = Number(size) * (unit === "rem" ? 16 : 1);
          return px < SMALLEST_PX;
        })
        .map(([found]) => `${file.slice(root.length + 1)}: ${found}`),
    );
    expect(small).toEqual([]);
  });
});
