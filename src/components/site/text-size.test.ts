import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SMALLEST_PX = 12;
const SIZE = /text-\[(\d*\.?\d+)(rem|px)\]/g;
// A declaration of a size in the stylesheet, and the first length in it: a
// clamp()'s first is its smallest.
const CSS_SIZE =
  /(--text-[a-z]+|font-size|font):\s*([^;]*?(\d*\.?\d+)(rem|px)[^;]*);/g;

const pixels = (size: string | undefined, unit: string | undefined) =>
  Number(size) * (unit === "rem" ? 16 : 1);

describe("the smallest text", () => {
  it("REQ-A11Y-06 no component sets its words below 12 px", () => {
    const root = join(process.cwd(), "src");
    const files = readdirSync(root, { recursive: true, encoding: "utf8" })
      .filter((file) => /\.tsx?$/.test(file) && !file.includes(".test."))
      .map((file) => join(root, file));
    expect(files.length).toBeGreaterThan(50);
    const small = files.flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(SIZE)]
        .filter(([, size, unit]) => pixels(size, unit) < SMALLEST_PX)
        .map(([found]) => `${file.slice(root.length + 1)}: ${found}`),
    );
    expect(small).toEqual([]);
  });

  it("REQ-A11Y-06 the stylesheet sets no words below 12 px but the scroll rail's names, which screen readers do not hear and the parts' headings repeat", () => {
    const css = readFileSync(
      join(process.cwd(), "src", "app", "globals.css"),
      "utf8",
    );
    const sizes = [...css.matchAll(CSS_SIZE)];
    // The theme's sizes are among them, so the scan reads what it should.
    expect(sizes.map(([, name]) => name)).toEqual(
      expect.arrayContaining(["--text-display", "--text-body", "--text-label"]),
    );
    const small = sizes
      .filter(([, , , size, unit]) => pixels(size, unit) < SMALLEST_PX)
      .map(([, name, value]) => `${name}: ${value}`);
    expect(small).toEqual(["font: 500 10.5px/1 var(--font-mono)"]);
    const rail = css.indexOf('[data-rail-piece="label"] {');
    expect(css.slice(rail, css.indexOf("}", rail))).toContain("10.5px");
  });
});
