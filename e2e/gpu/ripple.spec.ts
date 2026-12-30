import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { RIPPLE_SECONDS } from "../../src/engine/runtime/ripple";
import { median, percentile } from "../../src/engine/tier/probe";
import { compareImages } from "./cards";
import { PASS_MEDIAN_MS, watchErrors } from "./frame-times";
import { quietServices } from "../support/quiet";

// The development page sits in the root layout, so the analytics card would
// show over the field being measured: it counts as answered here, and
// PostHog's hosts and Cloudflare's script are answered in the page
// (D-204).
test.beforeEach(async ({ context }) => {
  await quietServices(context);
});

// The ripple (REQ-FORM-05) on the development page, headed, on this
// machine's GPU: tier 1 at 1,000,000 particles and forced tier 2 at 250,000.
// One ripple must change the frame as a ring that moves outward from the
// middle of the screen, then hand the field back as it was; the frame rate
// must hold while it plays; calm must ignore it. RIPPLE_FRAMES_DIR saves
// frames of each run for the review.

const VIEW = '[data-testid="engine-view"]';
const HOST = `${VIEW} [data-part="host"]`;
const CANVAS = `${HOST} > canvas`;
const FRAMES_DIR = process.env.RIPPLE_FRAMES_DIR;

const SETUPS = [
  { tier: 1, count: 1_000_000 },
  { tier: 2, count: 250_000 },
] as const;

// Where the ripple is looked at: the flow lines the field shows with no
// chapter, and the contact chapter's sky, the ripple's own place on the home
// page, at a fixed moment after dark over AlUla. floor: the least a ring's
// light must rise by as the crest passes it. The sky's stars hold still and
// its brightest cells are already white, so its rings rise by less.
const SCENES = [
  { name: "flow", query: "", settleMs: 9_000, floor: 0.06 },
  {
    name: "contact",
    query: "&chapter=contact&progress=0.5&when=2026-11-14T18:00:00Z",
    settleMs: 5_000,
    floor: 0.03,
  },
] as const;

// The frame is cut into rings by distance from its middle, as shares of its
// half diagonal, the measure the ripple itself uses (ripple.ts). The first
// ring is a few pixels and the last only the corners, so neither is read.
const RINGS = 10;
const READ = { from: 1, to: 8 } as const;
// When the ring is looked at, in seconds after the ripple was sent: its
// crest is then about a third, a half and three quarters of the way to the
// corners (ripple.ts rippleFront), a little farther by the time the frame
// is captured.
const MOMENTS = [0.5, 0.8, 1.05] as const;
// The field has had this long after the ripple's end before it is compared.
const AFTER_SECONDS = 0.5;
// A ring's light after the ripple may differ from before it by twice what
// the field's own motion changes over the same time, or by this, whichever
// is more.
const BACK_FLOOR = 0.06;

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

/** Frames drawn after the full ratio returns, before a capture. */
const FRAMES_AFTER_RATIO = 4;

/**
 * Waits for the drawing buffer's full pixel ratio, then for a few frames
 * drawn at it (eggs.spec.ts, atFullRatio).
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
    (count) =>
      new Promise<void>((resolve) => {
        let left = count;
        const tick = () => {
          left -= 1;
          if (left <= 0) resolve();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
    FRAMES_AFTER_RATIO,
  );
}

/** Presses the page's Ripple control, which bare mode hides, as a click. */
async function sendRipple(page: Page): Promise<number> {
  await page
    .locator(VIEW)
    .getByRole("button", { name: "Ripple", exact: true, includeHidden: true })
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
 * The light of a PNG capture in each ring: its luminance above the frame's
 * darkest pixel, summed by distance from the middle over the half diagonal.
 * Decoded in the page, as pixels.ts does.
 */
async function ringsOf(page: Page, png: Buffer): Promise<number[]> {
  return page.evaluate(
    async ({ data, count }) => {
      const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
      const bitmap = await createImageBitmap(
        new Blob([bytes], { type: "image/png" }),
      );
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext("2d");
      if (context === null) throw new Error("No 2D context to decode with");
      context.drawImage(bitmap, 0, 0);
      const { width, height } = bitmap;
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
      const rings = Array.from({ length: count }, () => 0);
      const halfDiagonal = Math.hypot(width, height) / 2;
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const distance =
            Math.hypot(x + 0.5 - width / 2, y + 0.5 - height / 2) /
            halfDiagonal;
          const ring = Math.min(Math.floor(distance * count), count - 1);
          rings[ring] =
            (rings[ring] ?? 0) +
            Math.max(luminance((y * width + x) * 4) - floor, 0);
        }
      }
      return rings;
    },
    { data: png.toString("base64"), count: RINGS },
  );
}

/** Each read ring's light in one capture over its light in another, less 1. */
function changeOf(from: readonly number[], to: readonly number[]): number[] {
  const changes: number[] = [];
  for (let ring = READ.from; ring <= READ.to; ring += 1) {
    const before = from[ring] ?? 0;
    changes.push(before > 0 ? (to[ring] ?? 0) / before - 1 : 0);
  }
  return changes;
}

/** The ring that rose most, as its number among all rings, and by how much. */
function peakOf(changes: readonly number[]): { ring: number; rise: number } {
  let at = 0;
  for (let index = 1; index < changes.length; index += 1) {
    if ((changes[index] ?? 0) > (changes[at] ?? 0)) at = index;
  }
  return { ring: READ.from + at, rise: changes[at] ?? 0 };
}

const largest = (changes: readonly number[]) =>
  Math.max(...changes.map((change) => Math.abs(change)));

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
    // A fraction: probe.ts clamps it to 0 to 1, so 95 would give the longest.
    p95Ms: percentile(deltas, 0.95),
    longestMs: Math.max(...deltas),
  };
}

const round = (value: number) => Math.round(value * 10000) / 10000;
const rounded = (value: unknown) =>
  JSON.stringify(value, (_, entry: unknown) =>
    typeof entry === "number" ? round(entry) : entry,
  );

for (const { tier, count } of SETUPS) {
  for (const scene of SCENES) {
    test(`REQ-FORM-05 REQ-ENG-05 one ripple changes the frame and hands the field back on tier ${tier}, ${scene.name}`, async ({
      page,
    }) => {
      test.setTimeout(150_000);
      const { errors } = watchErrors(page);
      await open(page, `tier=${tier}&count=${count}&bare=1${scene.query}`);
      await expect(settled(page, tier)).toHaveCount(1, { timeout: 90_000 });
      await atFullRatio(page);
      // The field starts on its noise homes; the frame to hand back is the
      // one it settles on.
      await page.waitForTimeout(scene.settleMs);
      const view = page.locator(VIEW);
      await expect(view).toHaveAttribute("data-ripple", "");
      const name = `tier${tier}-${scene.name}`;
      const span = RIPPLE_SECONDS + AFTER_SECONDS;

      // Two frames with no ripple, as far apart as the frames before and
      // after one: what the field's own motion changes in that time.
      const idleStart = Date.now();
      const idle = await capture(page, `${name}-idle`);
      await waitUntil(page, idleStart, span);
      const before = await capture(page, `${name}-before`);

      const start = await sendRipple(page);
      await expect(view).toHaveAttribute("data-ripple", "playing");
      // Every capture first and every measure after, so measuring never
      // delays the next moment.
      const shots: Buffer[] = [];
      for (const moment of MOMENTS) {
        await waitUntil(page, start, moment);
        shots.push(await capture(page, `${name}-${moment}s`));
      }
      await waitUntil(page, start, span);
      await expect(view).toHaveAttribute("data-ripple", "");
      const after = await capture(page, `${name}-after`);

      const idleRings = await ringsOf(page, idle);
      const beforeRings = await ringsOf(page, before);
      const drift = largest(changeOf(idleRings, beforeRings));
      const peaks: Array<{ ring: number; rise: number }> = [];
      for (const shot of shots) {
        peaks.push(peakOf(changeOf(beforeRings, await ringsOf(page, shot))));
      }
      const back = changeOf(beforeRings, await ringsOf(page, after));
      console.log(
        `ripple tier ${tier} ${scene.name}: drift ${round(drift)}, peaks ${rounded(
          MOMENTS.map((moment, index) => ({ moment, ...peaks[index] })),
        )}, after ${rounded(back)}`,
      );

      // A ring's light rises as the crest passes it, by more than the
      // field's own motion changes any ring.
      const [first, second, third] = peaks;
      if (first === undefined || second === undefined || third === undefined)
        throw new Error("no peaks");
      for (const [index, peak] of peaks.entries()) {
        expect(
          peak.rise,
          `at ${MOMENTS[index]} s a ring is lifted`,
        ).toBeGreaterThan(Math.max(scene.floor, 2 * drift));
      }
      // The ring that rose most is farther out at each moment: one wave,
      // moving outward from the middle.
      expect(second.ring).toBeGreaterThanOrEqual(first.ring);
      expect(third.ring).toBeGreaterThanOrEqual(second.ring);
      expect(third.ring).toBeGreaterThan(first.ring);
      // The field is handed back: no ring keeps the ripple's light.
      expect(largest(back), "the field is as before").toBeLessThanOrEqual(
        Math.max(BACK_FLOOR, 2 * drift),
      );
      expect(errors).toEqual([]);
    });
  }

  test(`REQ-FORM-05 REQ-PERF-06 REQ-ENG-06 the frame rate holds through a ripple on tier ${tier}`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await open(page, `tier=${tier}&count=${count}&bare=1`);
    await expect(settled(page, tier)).toHaveCount(1, { timeout: 90_000 });
    await atFullRatio(page);
    await page.waitForTimeout(1_500);
    const view = page.locator(VIEW);

    const plain = await frameWindow(page, 3_000);
    await sendRipple(page);
    // The press reached the page's control on a running field. That the
    // engine plays the ripple is what the rings above prove.
    await expect(view).toHaveAttribute("data-ripple", "playing");
    const windowMs = (RIPPLE_SECONDS - 0.4) * 1000;
    const during = await frameWindow(page, windowMs);
    console.log(
      `ripple frame times tier ${tier}: ${JSON.stringify({ plain, during })}`,
    );
    expect(plain.medianMs).toBeLessThanOrEqual(PASS_MEDIAN_MS[tier]);
    expect(during.medianMs).toBeLessThanOrEqual(PASS_MEDIAN_MS[tier]);
    // A stall shows as frames missing from what the median promises.
    expect(
      during.frames,
      "the frames its own median promises",
    ).toBeGreaterThanOrEqual((0.95 * windowMs) / during.medianMs);
  });

  test(`REQ-A11Y-03 REQ-FORM-05 calm ignores the ripple on tier ${tier}`, async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await open(
      page,
      `tier=${tier}&count=${count}&bare=1&chapter=contact&progress=0.5&when=2026-11-14T18:00:00Z&calm=1&ripple=1`,
    );
    await expect(settled(page, tier)).toHaveCount(1, { timeout: 90_000 });
    await page.waitForTimeout(1_000);
    const view = page.locator(VIEW);
    // ?ripple=1 was sent on ready and refused.
    await expect(view).toHaveAttribute("data-ripple", "");
    const still = await page.locator(CANVAS).screenshot();

    await sendRipple(page);
    await expect(view).toHaveAttribute("data-ripple", "");
    await page.waitForTimeout(RIPPLE_SECONDS * 500);
    const later = await page.locator(CANVAS).screenshot();
    const compared = await compareImages(page, still, later);
    expect(compared.changed, "nothing redraws the still").toBe(0);
  });
}

test("REQ-FORM-05 ?ripple=1 plays one ripple once a live tier is ready, on tier 1", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const view = page.locator(VIEW);
  // The attribute is the page's own; the light is the engine's. The field is
  // still coming in this soon after ready, so its rings are read against
  // those of a second load with no ripple, at the same moments.
  const loads: number[][][] = [];
  for (const query of ["&ripple=1", ""]) {
    await open(page, `tier=1&bare=1${query}`);
    // Looked for on every frame: a waiting expect can look a whole second
    // apart, and the ring would then be past the last one read.
    await page.waitForFunction(
      ({ selector, isPlaying }) => {
        const { ready, ripple, tier } =
          document.querySelector<HTMLElement>(selector)?.dataset ?? {};
        return (
          tier === "1" &&
          ready === "true" &&
          (!isPlaying || ripple === "playing")
        );
      },
      { selector: VIEW, isPlaying: query !== "" },
      { polling: "raf", timeout: 90_000 },
    );
    const start = Date.now();
    if (query === "") await expect(view).toHaveAttribute("data-ripple", "");
    const shots: Buffer[] = [];
    for (const moment of MOMENTS) {
      await waitUntil(page, start, moment);
      shots.push(
        await capture(page, `query${query === "" ? "-none" : ""}-${moment}s`),
      );
    }
    await expect(view).toHaveAttribute("data-ripple", "", {
      timeout: RIPPLE_SECONDS * 1000 + 5_000,
    });
    const rings: number[][] = [];
    for (const shot of shots) rings.push(await ringsOf(page, shot));
    loads.push(rings);
  }
  const [played = [], plain = []] = loads;
  const peaks = played.map((rings, index) =>
    peakOf(changeOf(plain[index] ?? [], rings)),
  );
  console.log(`ripple tier 1 ?ripple=1: peaks ${rounded(peaks)}`);
  for (const [index, peak] of peaks.entries()) {
    expect(
      peak.rise,
      `at ${MOMENTS[index]} s a ring is lifted`,
    ).toBeGreaterThan(SCENES[0].floor);
  }
  expect(peaks.at(-1)?.ring ?? 0, "the ring moves outward").toBeGreaterThan(
    peaks[0]?.ring ?? Infinity,
  );
});
