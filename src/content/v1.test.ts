import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { pages } from "./pages";
import { firstLoad, v1 } from "./v1";

const FOLDER = join(process.cwd(), "public", "v1");
const { shots } = v1.gallery;

function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (value === null || typeof value !== "object") return [];
  return Object.values(value).flatMap(strings);
}

const words = strings(v1);

/** The size of a WebP file in pixels, from its first chunk. */
function webpSize(bytes: Buffer) {
  expect(bytes.toString("ascii", 0, 4)).toBe("RIFF");
  expect(bytes.toString("ascii", 8, 12)).toBe("WEBP");
  const chunk = bytes.toString("ascii", 12, 16);
  if (chunk === "VP8 ") {
    return {
      width: bytes.readUInt16LE(26) & 0x3fff,
      height: bytes.readUInt16LE(28) & 0x3fff,
    };
  }
  if (chunk === "VP8X") {
    return {
      width: bytes.readUIntLE(24, 3) + 1,
      height: bytes.readUIntLE(27, 3) + 1,
    };
  }
  throw new Error(`Unknown WebP chunk ${chunk}`);
}

describe("the v1 archive", () => {
  it("REQ-CNT-09 five pages are shown, and the dashboard and the guestbook are named as not shown", () => {
    expect(shots.map((shot) => shot.id)).toEqual([
      "home",
      "about",
      "uses",
      "achievements",
      "contact",
    ]);
    expect(v1.gallery.notes.join(" ")).toContain(
      "The dashboard and the guestbook are not shown",
    );
  });

  it("REQ-CNT-09 REQ-PERF-01 every shot has both files in public/v1 at the size it states, at most 100 KB each, and no other file is there", () => {
    const named = shots.flatMap(({ desktop, phone }) => [desktop, phone]);
    for (const { src, width, height } of named) {
      const file = join(process.cwd(), "public", src);
      expect(webpSize(readFileSync(file)), src).toEqual({ width, height });
      expect(statSync(file).size, src).toBeLessThanOrEqual(100_000);
    }
    expect(readdirSync(FOLDER).sort()).toEqual(
      named.map(({ src }) => src.replace("/v1/", "")).sort(),
    );
  });

  it("REQ-CNT-09 REQ-A11Y-02 every shot has a title, a caption and an alt text of its own for each view", () => {
    const alts = shots.flatMap(({ desktop, phone }) => [
      desktop.alt,
      phone.alt,
    ]);
    expect(new Set(alts).size).toBe(alts.length);
    for (const { title, caption, desktop, phone } of shots) {
      expect(title.trim()).not.toBe("");
      expect(caption.trim()).not.toBe("");
      expect(desktop.alt).toContain("on a desktop");
      expect(phone.alt).toContain("on a phone");
    }
  });

  it("REQ-SEO-05 A15 the words say what was left out: the drawing on every page, the claim on the two that made it, and never repeat the claim", () => {
    expect(v1.gallery.notes).toContain(
      "The drawing of T7SEN and one claim are left out of the pictures.",
    );
    for (const { id, leftOut } of shots) {
      expect(leftOut, id).toMatch(/^Left out: the drawing of T7SEN/);
      expect(leftOut.includes("one claim"), id).toBe(
        id === "home" || id === "about",
      );
    }
    for (const text of words) expect(text).not.toMatch(/0\.1|top \d/i);
  });

  it("REQ-CNT-09 A1 the before and after states the one measured pair, how and when it was measured, and that the 3D loads later", () => {
    expect(v1.compare.before.kilobytes).toBe(firstLoad.v1);
    expect(v1.compare.after.kilobytes).toBe(firstLoad.now);
    const measured = readFileSync(
      join(process.cwd(), "docs/results/2026-12-24-v1-first-load.md"),
      "utf8",
    );
    const gzip = (row: string) =>
      Math.round(
        Number(
          new RegExp(`\\| ${row}, home page \\| \\d+ \\| ([\\d.]+) KB`).exec(
            measured,
          )?.[1],
        ),
      );
    expect(gzip("v1")).toBe(firstLoad.v1);
    expect(gzip("This site")).toBe(firstLoad.now);
    expect(v1.compare.figure.note).toContain(firstLoad.date);
    expect(v1.compare.figure.note).toContain("gzip");
    expect(v1.compare.figure.note).toContain("the 3D loads after that");
  });

  it("REQ-CNT-05 no marker is left in the archive or its page's words", () => {
    for (const text of [...words, ...strings(pages.v1)]) {
      expect(text).not.toMatch(/\[(?:FILL|CONFIRM)/);
    }
    expect(pages.v1).not.toHaveProperty("archive");
  });

  it("REQ-CNT-09 no words link to a repository, which is private", () => {
    for (const text of words) expect(text).not.toMatch(/github|https?:/i);
  });

  it("REQ-HYG-06 no dash stands in for punctuation", () => {
    for (const text of words)
      expect(text).not.toMatch(/[\u2013\u2014]|\x20-\x20/);
  });
});
