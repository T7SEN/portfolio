import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { REFORM_FADE_FROM, REFORM_LAND } from "../../src/engine/runtime/carry";
import {
  CARRY_GATHER_MS,
  CARRY_REFORM_MS,
  CARRY_SCATTER_MS,
} from "../../src/engine/story";
import { median, percentile } from "../../src/engine/tier/probe";
import type { Stage } from "../../src/engine/types";
import { boxOfStage, compareImages } from "./cards";
import { PASS_MEDIAN_MS, watchErrors } from "./frame-times";
import type { Box } from "./pixels";
import { quietServices } from "../support/quiet";

// The development page sits in the root layout, so the analytics card would
// show over the field being measured: it counts as answered here, and
// PostHog's hosts and Cloudflare's script are answered in the page
// (D-204).
test.beforeEach(async ({ context }) => {
  await quietServices(context);
});

// The carry (REQ-MOT-02, REQ-MOT-03) on the development page, headed, on
// this machine's GPU: tier 1 at 1,000,000 particles and forced tier 2 at
// 250,000. A scatter must take the light out of the hero's dot and away,
// then hold the field dark; a gather must bring it back to the dot; a
// re-form must land the light in the sample title's box and the sample
// picture's box; the frame rate must hold through each move; calm and tier
// 3 must ignore it. CARRY_FRAMES_DIR saves frames of each run for the
// review.

const VIEW = '[data-testid="engine-view"]';
const HOST = `${VIEW} [data-part="host"]`;
const CANVAS = `${HOST} > canvas`;
const FRAMES_DIR = process.env.CARRY_FRAMES_DIR;

const SETUPS = [
  { tier: 1, count: 1_000_000 },
  { tier: 2, count: 250_000 },
] as const;

const BUTTONS = {
  scatter: "Scatter",
  reform: "Re-form",
  gather: "Gather",
} as const;

// Round the hero's dot in the middle of the canvas (no stage is sent, so the
// dot sits at the frame's centre): its disc, its rings and the brightest of
// its halo, in CSS pixels.
const DOT_REACH_PX = 64;
// Round each re-form box: the glow's blur, a landing particle's share of a
// point and the halftone's cells reach this far past the letters.
const BOX_MARGIN_PX = 24;

async function open(page: Page, query: string) {
  await page.goto(`/engine?${query}`);
  // The development server's badge, and the real cursor, which would stir
  // the field: these checks never stir.
  await page.addStyleTag({
    content: `nextjs-portal { display: none; } ${HOST} { pointer-events: none !important; }`,
  });
}

function settled(page: Page, tier: 1 | 2) {
  return page.locator(`${VIEW}[data-tier="${tier}"][data-ready="true"]`);
}

/**
 * Waits for the drawing buffer's full pixel ratio, then for a few frames
 * drawn at it (ripple.spec.ts, atFullRatio).
 */
async function atFullRatio(page: Page) {
  await expect
    .poll(
      () =>
        page
          .locator(CANVAS)
          .evaluate((element) =>
            element instanceof HTMLCanvasElement
              ? element.width / element.clientWidth
              : 0,
          ),
      {
        message: "the field is drawn at its full pixel ratio",
        timeout: 15_000,
      },
    )
    .toBe(1);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        let left = 4;
        const tick = () => {
          left -= 1;
          if (left <= 0) resolve();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
  );
}

/** Presses one of the page's carry controls, which bare mode hides, as a click. */
async function press(page: Page, move: keyof typeof BUTTONS): Promise<number> {
  await page
    .locator(VIEW)
    .getByRole("button", {
      name: BUTTONS[move],
      exact: true,
      includeHidden: true,
    })
    .dispatchEvent("click");
  return Date.now();
}

async function waitUntil(page: Page, start: number, seconds: number) {
  const left = start + seconds * 1000 - Date.now();
  if (left > 0) await page.waitForTimeout(left);
}

async function capture(page: Page, name: string): Promise<Buffer> {
  const png = await page.locator(CANVAS).screenshot();
  if (FRAMES_DIR !== undefined) {
    mkdirSync(FRAMES_DIR, { recursive: true });
    writeFileSync(path.join(FRAMES_DIR, `${name}.png`), png);
  }
  return png;
}

/**
 * The light of a PNG capture: its luminance above the frame's darkest pixel,
 * summed over the whole image and over each box (in CSS pixels of a canvas
 * this wide; boxes may overlap the edges). Decoded in the page, as
 * pixels.ts does.
 */
async function lightOf(
  page: Page,
  png: Buffer,
  cssWidth: number,
  boxes: readonly Box[],
): Promise<{ total: number; inside: number[]; union: number }> {
  return page.evaluate(
    async ({ data, width: cssWide, regions }) => {
      const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
      const bitmap = await createImageBitmap(
        new Blob([bytes], { type: "image/png" }),
      );
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext("2d");
      if (context === null) throw new Error("No 2D context to decode with");
      context.drawImage(bitmap, 0, 0);
      const { width, height } = bitmap;
      const scale = width / cssWide;
      const pixels = context.getImageData(0, 0, width, height).data;
      const linear = (channel: number) => {
        const value = channel / 255;
        return value <= 0.04045
          ? value / 12.92
          : ((value + 0.055) / 1.055) ** 2.4;
      };
      const luminance = (at: number) =>
        0.2126 * linear(pixels[at] ?? 0) +
        0.7152 * linear(pixels[at + 1] ?? 0) +
        0.0722 * linear(pixels[at + 2] ?? 0);
      let floor = Infinity;
      for (let at = 0; at < pixels.length; at += 4) {
        floor = Math.min(floor, luminance(at));
      }
      const scaled = regions.map((box) => ({
        x0: box.x * scale,
        y0: box.y * scale,
        x1: (box.x + box.width) * scale,
        y1: (box.y + box.height) * scale,
      }));
      let total = 0;
      let union = 0;
      const inside = scaled.map(() => 0);
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const light = Math.max(luminance((y * width + x) * 4) - floor, 0);
          if (light === 0) continue;
          total += light;
          let within = false;
          for (const [index, box] of scaled.entries()) {
            if (x >= box.x0 && x < box.x1 && y >= box.y0 && y < box.y1) {
              inside[index] = (inside[index] ?? 0) + light;
              within = true;
            }
          }
          if (within) union += light;
        }
      }
      return { total, inside, union };
    },
    { data: png.toString("base64"), width: cssWidth, regions: [...boxes] },
  );
}

async function canvasSize(page: Page) {
  return page.locator(CANVAS).evaluate((element) => ({
    width: element.clientWidth,
    height: element.clientHeight,
  }));
}

/** A box grown by a margin on every side. */
function grown(box: Box, margin: number): Box {
  return {
    x: box.x - margin,
    y: box.y - margin,
    width: box.width + 2 * margin,
    height: box.height + 2 * margin,
  };
}

/** requestAnimationFrame intervals over a window, in ms. */
async function frameWindow(page: Page, windowMs: number) {
  const deltas = await page.evaluate(
    (length) =>
      new Promise<number[]>((resolve) => {
        const found: number[] = [];
        let start: number | null = null;
        let last = 0;
        const tick = (now: number) => {
          if (start === null) start = now;
          else found.push(now - last);
          last = now;
          if (now - start >= length) resolve(found);
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
    windowMs,
  );
  return {
    frames: deltas.length,
    medianMs: median(deltas),
    p95Ms: percentile(deltas, 0.95),
    longestMs: Math.max(...deltas),
  };
}

const round = (value: number) => Math.round(value * 10000) / 10000;

for (const { tier, count } of SETUPS) {
  test(`REQ-MOT-03 REQ-ENG-05 a scatter takes the light out of the hero's dot and holds the field dark, and a gather brings it back to the dot, on tier ${tier}`, async ({
    page,
  }) => {
    test.setTimeout(150_000);
    const { errors } = watchErrors(page);
    await open(
      page,
      `tier=${tier}&count=${count}&bare=1&chapter=hero&progress=0`,
    );
    await expect(settled(page, tier)).toHaveCount(1, { timeout: 90_000 });
    await atFullRatio(page);
    await page.waitForTimeout(1_500);
    const view = page.locator(VIEW);
    const { width, height } = await canvasSize(page);
    const dot: Box = {
      x: width / 2 - DOT_REACH_PX,
      y: height / 2 - DOT_REACH_PX,
      width: 2 * DOT_REACH_PX,
      height: 2 * DOT_REACH_PX,
    };
    const name = `tier${tier}-hero`;

    const before = await lightOf(
      page,
      await capture(page, `${name}-before`),
      width,
      [dot],
    );

    const scattered = await press(page, "scatter");
    await expect(view).toHaveAttribute("data-carry", "scatter");
    await waitUntil(page, scattered, 0.3);
    const flying = await lightOf(
      page,
      await capture(page, `${name}-scatter-0.3s`),
      width,
      [dot],
    );
    await waitUntil(page, scattered, CARRY_SCATTER_MS / 1000 + 0.4);
    await expect(view).toHaveAttribute("data-carry", "held");
    const held = await lightOf(
      page,
      await capture(page, `${name}-held`),
      width,
      [dot],
    );

    const gathered = await press(page, "gather");
    await expect(view).toHaveAttribute("data-carry", "gather");
    // Mid flight: the dot's own particles have set off from beyond the edges.
    await waitUntil(page, gathered, 0.4);
    const gathering = await lightOf(
      page,
      await capture(page, `${name}-gather-0.4s`),
      width,
      [dot],
    );
    // For the review: nearly home.
    await waitUntil(page, gathered, 0.7);
    await capture(page, `${name}-gather-0.7s`);
    await waitUntil(page, gathered, CARRY_GATHER_MS / 1000 + 0.6);
    await expect(view).toHaveAttribute("data-carry", "");
    const back = await lightOf(
      page,
      await capture(page, `${name}-back`),
      width,
      [dot],
    );

    const share = (light: { total: number; inside: number[] }) =>
      light.total > 0 ? (light.inside[0] ?? 0) / light.total : 0;
    console.log(
      `carry tier ${tier} hero: ${JSON.stringify({
        before: { total: round(before.total), dot: round(share(before)) },
        flying: { total: round(flying.total), dot: round(share(flying)) },
        held: round(held.total),
        gathering: {
          total: round(gathering.total),
          dot: round(share(gathering)),
        },
        back: { total: round(back.total), dot: round(share(back)) },
      })}`,
    );

    // At rest the hero's light is the dot's.
    expect(share(before)).toBeGreaterThan(0.6);
    // Mid scatter the light has left the dot for the rest of the frame.
    expect(flying.inside[0] ?? 0).toBeLessThan(0.5 * (before.inside[0] ?? 0));
    expect(flying.total - (flying.inside[0] ?? 0)).toBeGreaterThan(
      2 * (before.total - (before.inside[0] ?? 0)),
    );
    // Held: the field is dark until the next move.
    expect(held.total).toBeLessThan(0.05 * before.total);
    // Gathering, the light comes in across the frame.
    expect(gathering.total).toBeGreaterThan(0.2 * before.total);
    // Back: the dot holds the light again, about as before.
    expect(share(back)).toBeGreaterThan(0.6);
    expect(back.inside[0] ?? 0).toBeGreaterThan(0.6 * (before.inside[0] ?? 0));
    expect(back.inside[0] ?? 0).toBeLessThan(1.6 * (before.inside[0] ?? 0));
    expect(errors).toEqual([]);
  });

  test(`REQ-MOT-02 REQ-ENG-05 a re-form lands the light in the title's box and the picture's box, then holds the field dark, on tier ${tier}`, async ({
    page,
  }) => {
    test.setTimeout(150_000);
    const { errors } = watchErrors(page);
    await open(
      page,
      `tier=${tier}&count=${count}&bare=1&chapter=work&progress=0.5`,
    );
    await expect(settled(page, tier)).toHaveCount(1, { timeout: 90_000 });
    await atFullRatio(page);
    await page.waitForTimeout(3_000);
    const view = page.locator(VIEW);
    const { width, height } = await canvasSize(page);
    const title = JSON.parse(
      (await view.getAttribute("data-carry-title")) ?? "null",
    ) as Stage;
    const picture = JSON.parse(
      (await view.getAttribute("data-carry-picture")) ?? "null",
    ) as Stage;
    const boxes = [
      grown(boxOfStage(title, width, height), BOX_MARGIN_PX),
      grown(boxOfStage(picture, width, height), BOX_MARGIN_PX),
    ];
    const name = `tier${tier}-reform`;
    const before = await lightOf(
      page,
      await capture(page, `${name}-before`),
      width,
      boxes,
    );

    const start = await press(page, "reform");
    await expect(view).toHaveAttribute("data-carry", "reform");
    const seconds = CARRY_REFORM_MS / 1000;
    // For the review: in flight.
    await waitUntil(page, start, 0.45);
    const flying = await capture(page, `${name}-flying`);
    // Landed, before the fade.
    await waitUntil(
      page,
      start,
      ((REFORM_LAND + REFORM_FADE_FROM) / 2) * seconds,
    );
    const landed = await lightOf(
      page,
      await capture(page, `${name}-landed`),
      width,
      boxes,
    );
    await waitUntil(page, start, seconds + 0.4);
    await expect(view).toHaveAttribute("data-carry", "held");
    const held = await lightOf(
      page,
      await capture(page, `${name}-held`),
      width,
      boxes,
    );

    console.log(
      `carry tier ${tier} reform: ${JSON.stringify({
        before: round(before.total),
        flying: round((await lightOf(page, flying, width, [])).total),
        landed: {
          total: round(landed.total),
          inBoxes: round(landed.union / landed.total),
          title: round((landed.inside[0] ?? 0) / landed.total),
          picture: round((landed.inside[1] ?? 0) / landed.total),
        },
        held: round(held.total),
      })}`,
    );

    // Most of the light is in the two boxes, and each holds a real share.
    expect(landed.union / landed.total).toBeGreaterThan(0.75);
    expect((landed.inside[0] ?? 0) / landed.total).toBeGreaterThan(0.1);
    expect((landed.inside[1] ?? 0) / landed.total).toBeGreaterThan(0.2);
    expect(held.total).toBeLessThan(0.05 * landed.total);
    expect(errors).toEqual([]);
  });

  test(`REQ-MOT-02 REQ-MOT-03 REQ-PERF-06 REQ-ENG-06 the frame rate holds through a scatter, a re-form and a gather, on tier ${tier}`, async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await open(page, `tier=${tier}&count=${count}&bare=1&chapter=hero`);
    await expect(settled(page, tier)).toHaveCount(1, { timeout: 90_000 });
    await atFullRatio(page);
    await page.waitForTimeout(1_500);

    const plain = await frameWindow(page, 2_000);
    const moves = [
      ["scatter", CARRY_SCATTER_MS],
      ["gather", CARRY_GATHER_MS],
      ["reform", CARRY_REFORM_MS],
      ["gather", CARRY_GATHER_MS],
    ] as const;
    const during: Array<Awaited<ReturnType<typeof frameWindow>>> = [];
    for (const [move, ms] of moves) {
      await press(page, move);
      // The press reached the page's control on a running field. That the
      // engine plays each move is what the light tests above prove.
      await expect(page.locator(VIEW)).toHaveAttribute("data-carry", move);
      during.push(await frameWindow(page, ms - 100));
      await page.waitForTimeout(300);
    }
    console.log(
      `carry frame times tier ${tier}: ${JSON.stringify({ plain, during })}`,
    );
    expect(plain.medianMs).toBeLessThanOrEqual(PASS_MEDIAN_MS[tier]);
    for (const [index, window] of during.entries()) {
      const ms = moves[index]?.[1] ?? 1000;
      expect(window.medianMs).toBeLessThanOrEqual(PASS_MEDIAN_MS[tier]);
      // A stall shows as frames missing from what the median promises.
      expect(
        window.frames,
        `${moves[index]?.[0]}: the frames its own median promises`,
      ).toBeGreaterThanOrEqual((0.95 * (ms - 100)) / window.medianMs);
    }
  });

  test(`REQ-A11Y-03 REQ-MOT-03 calm ignores a carry on tier ${tier}`, async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await open(
      page,
      `tier=${tier}&count=${count}&bare=1&chapter=hero&calm=1&carry=scatter`,
    );
    await expect(settled(page, tier)).toHaveCount(1, { timeout: 90_000 });
    await page.waitForTimeout(1_000);
    const view = page.locator(VIEW);
    // ?carry=scatter was sent on ready and refused.
    await expect(view).toHaveAttribute("data-carry", "");
    const still = await page.locator(CANVAS).screenshot();

    await press(page, "scatter");
    await press(page, "reform");
    await expect(view).toHaveAttribute("data-carry", "");
    await page.waitForTimeout(CARRY_SCATTER_MS);
    const later = await page.locator(CANVAS).screenshot();
    const compared = await compareImages(page, still, later);
    expect(compared.changed, "nothing redraws the still").toBe(0);
  });
}

test("REQ-MOT-02 REQ-MOT-03 the soft fallback field carries too: a re-form lands in its boxes and a gather brings the field back, on tier 1", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const { errors } = watchErrors(page);
  await open(page, "tier=1&bare=1&look=soft&chapter=work&progress=0.5");
  await expect(settled(page, 1)).toHaveCount(1, { timeout: 90_000 });
  await atFullRatio(page);
  await page.waitForTimeout(2_000);
  const view = page.locator(VIEW);
  await expect(view).toHaveAttribute("data-live-look", "soft");
  const { width, height } = await canvasSize(page);
  const boxes = [
    grown(
      boxOfStage(
        JSON.parse(
          (await view.getAttribute("data-carry-title")) ?? "null",
        ) as Stage,
        width,
        height,
      ),
      BOX_MARGIN_PX,
    ),
    grown(
      boxOfStage(
        JSON.parse(
          (await view.getAttribute("data-carry-picture")) ?? "null",
        ) as Stage,
        width,
        height,
      ),
      BOX_MARGIN_PX,
    ),
  ];
  const seconds = CARRY_REFORM_MS / 1000;
  const start = await press(page, "reform");
  await waitUntil(
    page,
    start,
    ((REFORM_LAND + REFORM_FADE_FROM) / 2) * seconds,
  );
  const landed = await lightOf(
    page,
    await capture(page, "tier1-soft-landed"),
    width,
    boxes,
  );
  await waitUntil(page, start, seconds + 0.3);
  const gathered = await press(page, "gather");
  await waitUntil(page, gathered, CARRY_GATHER_MS / 1000 + 0.5);
  await expect(view).toHaveAttribute("data-carry", "");
  const back = await lightOf(
    page,
    await capture(page, "tier1-soft-back"),
    width,
    [],
  );
  console.log(
    `carry tier 1 soft: ${JSON.stringify({
      landed: round(landed.union / landed.total),
      back: round(back.total),
    })}`,
  );
  expect(landed.union / landed.total).toBeGreaterThan(0.75);
  expect(back.total).toBeGreaterThan(landed.total * 0.2);
  expect(errors).toEqual([]);
});

test("REQ-MOT-03 the soft fallback field's hero dot leaves with a scatter and stays dark while it is held, on tier 1", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await open(page, "tier=1&bare=1&look=soft&chapter=hero&progress=0");
  await expect(settled(page, 1)).toHaveCount(1, { timeout: 90_000 });
  await expect(page.locator(VIEW)).toHaveAttribute("data-live-look", "soft");
  await atFullRatio(page);
  await page.waitForTimeout(1_500);
  const { width } = await canvasSize(page);
  const before = await lightOf(
    page,
    await capture(page, "tier1-soft-hero-before"),
    width,
    [],
  );
  const start = await press(page, "scatter");
  await waitUntil(page, start, CARRY_SCATTER_MS / 1000 + 0.4);
  await expect(page.locator(VIEW)).toHaveAttribute("data-carry", "held");
  const held = await lightOf(
    page,
    await capture(page, "tier1-soft-hero-held"),
    width,
    [],
  );
  console.log(
    `carry tier 1 soft hero: ${JSON.stringify({ before: round(before.total), held: round(held.total) })}`,
  );
  expect(before.total).toBeGreaterThan(0);
  expect(held.total).toBeLessThan(0.01 * before.total);
});

test("REQ-MOT-03 tier 3 ignores a carry: there is no field to carry", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { errors } = watchErrors(page);
  await open(page, "tier=3&bare=1&carry=scatter");
  const view = page.locator(VIEW);
  await expect(view).toHaveAttribute("data-status", "still", {
    timeout: 60_000,
  });
  await press(page, "gather");
  await expect(view).toHaveAttribute("data-carry", "");
  await expect(page.locator(CANVAS)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("REQ-MOT-02 ?carry=reform plays one re-form once a live tier is ready, on tier 1", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await open(page, "tier=1&bare=1&chapter=work&progress=0.5&carry=reform");
  const view = page.locator(VIEW);
  await expect(view).toHaveAttribute("data-carry", "reform", {
    timeout: 90_000,
  });
  // The attribute is the page's own; the light is the engine's. Read as it
  // lands and once it is held dark.
  const start = Date.now();
  const { width, height } = await canvasSize(page);
  const boxes = [];
  for (const name of ["data-carry-title", "data-carry-picture"]) {
    const stage = JSON.parse(
      (await view.getAttribute(name)) ?? "null",
    ) as Stage;
    boxes.push(grown(boxOfStage(stage, width, height), BOX_MARGIN_PX));
  }
  const seconds = CARRY_REFORM_MS / 1000;
  await waitUntil(
    page,
    start,
    ((REFORM_LAND + REFORM_FADE_FROM) / 2) * seconds,
  );
  const landed = await lightOf(
    page,
    await capture(page, "tier1-query-landed"),
    width,
    boxes,
  );
  await expect(view).toHaveAttribute("data-carry", "held", {
    timeout: CARRY_REFORM_MS + 5_000,
  });
  await page.waitForTimeout(300);
  const held = await lightOf(
    page,
    await capture(page, "tier1-query-held"),
    width,
    [],
  );
  console.log(
    `carry tier 1 ?carry=reform: ${JSON.stringify({ landed: round(landed.union / landed.total), light: round(landed.total), held: round(held.total) })}`,
  );
  expect(landed.total).toBeGreaterThan(0);
  expect(landed.union / landed.total).toBeGreaterThan(0.75);
  expect(held.total).toBeLessThan(0.05 * landed.total);
});
