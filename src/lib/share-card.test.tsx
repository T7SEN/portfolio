// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { shareCards } from "@/content/share-cards";
import { contrastRatio } from "@/tokens/contrast";
import { colors } from "@/tokens/colors";

type Options = {
  width: number;
  height: number;
  fonts: { name: string; data: Buffer }[];
};

const drawn = vi.hoisted(() => ({ calls: [] as unknown[][] }));

vi.mock("server-only", () => ({}));
vi.mock("next/og", () => ({
  ImageResponse: class {
    constructor(...args: unknown[]) {
      drawn.calls.push(args);
    }
  },
}));

import {
  CARD_SIZE,
  COLUMN,
  GROUND,
  LINE_SIZE,
  shareCardImage,
  titleSize,
} from "./share-card";

const cards = Object.values(shareCards);

/** Each character's advance width in a TrueType font, in ems. */
function advances(file: string): (character: string) => number {
  const font = readFileSync(join(process.cwd(), file));
  const tables = new Map<string, number>();
  for (let i = 0; i < font.readUInt16BE(4); i += 1) {
    const entry = 12 + i * 16;
    tables.set(
      font.toString("latin1", entry, entry + 4),
      font.readUInt32BE(entry + 8),
    );
  }
  const table = (name: string) => {
    const offset = tables.get(name);
    if (offset === undefined) throw new Error(`${file} has no ${name}`);
    return offset;
  };
  const unitsPerEm = font.readUInt16BE(table("head") + 18);
  const metrics = font.readUInt16BE(table("hhea") + 34);
  const cmap = table("cmap");
  const map = Array.from(
    { length: font.readUInt16BE(cmap + 2) },
    (_, i) => cmap + font.readUInt32BE(cmap + 8 + i * 8),
  ).find((offset) => font.readUInt16BE(offset) === 4);
  if (map === undefined) throw new Error(`${file} has no format 4 map`);

  return (character) => {
    const code = character.charCodeAt(0);
    const double = font.readUInt16BE(map + 6);
    for (let i = 0; i < double; i += 2) {
      if (code > font.readUInt16BE(map + 14 + i)) continue;
      const start = font.readUInt16BE(map + 16 + double + i);
      if (code < start) break;
      const delta = font.readUInt16BE(map + 16 + 2 * double + i);
      const rangeAt = map + 16 + 3 * double + i;
      const range = font.readUInt16BE(rangeAt);
      const glyph =
        range === 0
          ? (code + delta) & 0xffff
          : font.readUInt16BE(rangeAt + range + 2 * (code - start));
      const metric = Math.min(glyph, metrics - 1);
      return font.readUInt16BE(table("hmtx") + metric * 4) / unitsPerEm;
    }
    throw new Error(`${file} cannot draw "${character}"`);
  };
}

/** The width of every line of a text, broken at its spaces only. */
function lineWidths(
  text: string,
  size: number,
  advance: (character: string) => number,
  tracking = 0,
): number[] {
  const width = (words: string) =>
    [...words].reduce((sum, c) => sum + (advance(c) + tracking) * size, 0);
  const lines: string[] = [];
  for (const word of text.split(" ")) {
    const last = lines.at(-1);
    if (last !== undefined && width(`${last} ${word}`) <= COLUMN) {
      lines[lines.length - 1] = `${last} ${word}`;
    } else {
      lines.push(word);
    }
  }
  return lines.map(width);
}

const unbounded = advances("assets/fonts/Unbounded-Bold.ttf");
const geist = advances(
  "node_modules/geist/dist/fonts/geist-sans/Geist-Regular.ttf",
);

beforeEach(() => {
  drawn.calls.length = 0;
});

async function draw(
  card: (typeof cards)[number],
): Promise<{ markup: string; options: Options }> {
  await shareCardImage(card);
  const [element, options] = drawn.calls.at(-1) as [ReactElement, Options];
  return { markup: renderToStaticMarkup(element), options };
}

describe("share card", () => {
  test.each(cards)(
    "REQ-SEO-02: $address keeps its title whole, on three lines at most",
    ({ title }) => {
      const widths = lineWidths(title, titleSize(title), unbounded, -0.02);
      expect(widths.length).toBeLessThanOrEqual(3);
      expect(Math.max(...widths)).toBeLessThanOrEqual(COLUMN);
    },
  );

  test.each(cards)(
    "REQ-SEO-02: $address keeps its line on two lines at most",
    ({ line }) => {
      const widths = lineWidths(line, LINE_SIZE, geist);
      expect(widths.length).toBeLessThanOrEqual(2);
      expect(Math.max(...widths)).toBeLessThanOrEqual(COLUMN);
    },
  );

  test("REQ-SEO-02: a short title is large; a long one, or one long word, is smaller", () => {
    expect(titleSize("Work")).toBe(80);
    expect(titleSize("Coup Online")).toBe(80);
    expect(titleSize("Leaderboard")).toBe(56);
    expect(titleSize("Tell me what you are building.")).toBe(56);
  });

  test("REQ-SEO-02: a card is 1200 by 630 and says its words", async () => {
    const card = shareCards["/work/coup-online"];
    const { markup, options } = await draw(card);
    expect(options).toMatchObject({ width: 1200, height: 630 });
    expect(CARD_SIZE).toEqual({ width: 1200, height: 630 });
    for (const words of [
      "T7SEN",
      card.label.join(" · "),
      card.title,
      card.line,
      card.address,
    ]) {
      expect(markup).toContain(`>${words}<`);
    }
  });

  test("REQ-SEO-02: every font is one the renderer reads, never woff2", async () => {
    const { options } = await draw(shareCards["/"]);
    expect(options.fonts.map((font) => font.name)).toEqual([
      "Unbounded",
      "Geist",
      "Geist Mono",
    ]);
    for (const { data } of options.fonts) {
      expect(data.readUInt32BE(0)).toBe(0x00010000);
    }
  });

  test("REQ-A11Y-06: the text sits on solid ground, clear of the picture", async () => {
    const { markup } = await draw(shareCards["/contact"]);
    const ground =
      /width:(\d+)px;height:630px;background-image:linear-gradient\(to right, (\S+), (\S+) ([\d.]+)%/.exec(
        markup,
      );
    if (!ground) throw new Error("The card has no ground");
    // Drawn over the picture, and one solid colour as far as the text goes.
    expect(ground.index).toBeGreaterThan(markup.indexOf("<img"));
    expect(ground.slice(2, 4)).toEqual([colors.void, colors.void]);
    expect((Number(ground[1]) * Number(ground[4])) / 100).toBeCloseTo(GROUND);
    expect(markup).toContain(`padding:64px ${GROUND - COLUMN}px`);
    for (const color of [colors.text, colors.muted, colors.glow]) {
      expect(contrastRatio(color, colors.void)).toBeGreaterThanOrEqual(4.5);
    }
  });

  test.each(cards)(
    "REQ-SEO-02: $picture is a PNG of 690 by 630",
    ({ picture }) => {
      const file = readFileSync(join(process.cwd(), "assets/og", picture));
      expect(file.toString("latin1", 1, 4)).toBe("PNG");
      expect([file.readUInt32BE(16), file.readUInt32BE(20)]).toEqual([
        690, 630,
      ]);
    },
  );
});
