import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { PARTICLES } from "../../src/engine/config";
import { calmProgress } from "../../src/engine/runtime/story";
import { LIVE_PASSES, PASSES } from "../../src/engine/story";
import {
  PASS_MEDIAN_MS,
  WARM_UP_MS,
  WINDOW_MS,
  measureFrames,
  watchErrors,
  type FrameSummary,
} from "../gpu/frame-times";
import { pixelStats, type Box } from "../gpu/pixels";
import { withoutLoader } from "../support/loader";
import {
  PASS_STAGE,
  scrollToPassStage,
  scrollToPlace,
  waitForStory,
} from "../support/story";
import { FIELD, HOST, setFieldVeil } from "../support/tiers";
import { quietServices } from "../support/quiet";

// Every tab opens the home page with no loader cover: withoutLoader
// serves each page with its inline script emptied, as a blocked script
// leaves it. e2e/headed/loader.spec.ts covers the cover (REQ-LOAD-01).
test.beforeEach(async ({ context }) => {
  await withoutLoader(context);
  await quietServices(context);
});

// The making-of chapter on the production home page, headed, on this
// machine's GPU (REQ-PERF-06, REQ-TIER-05, REQ-ENG-09). The field forms the
// T7 mark in one frame cut into five strips, and draws the tier's passes live
// in them, all at the same moment (home/pass-viewer.tsx, D-259). The frame
// times are taken with the frame in the middle of the screen, while the page
// scrolls past it both ways, so the mark forms and is let go, and while its
// strips open and close. Frame times are read from requestAnimationFrame,
// which never runs faster than the display, so a median on the display's
// refresh interval is that interval, not the GPU's cost. Then the mark and
// its passes are measured where they are drawn, the strips must fill before
// the mark counts as formed, and none may be dark while it does.
//
// With CAPTURE_STUDY_SHOT set to a folder, one more test saves the field
// chapter with the T7SEN wordmark formed, on tier 1 at twice the pixel
// density, for the study's screenshot.

const TIERS = [
  {
    tier: 1,
    hideWebGpu: false,
    reason: "probe-pass",
    backend: "WebGPU",
    particles: PARTICLES.tier1,
  },
  {
    tier: 2,
    hideWebGpu: true,
    reason: "no-webgpu",
    backend: "WebGL2",
    particles: PARTICLES.tier2Desktop,
  },
] as const;
type TierSetup = (typeof TIERS)[number];

const VIEWER = "main [data-pass-viewer]";
const FORM_TIMEOUT_MS = 20_000;
// The field needs about a second and a half to gather after a jump.
const SETTLE_MS = 3_000;
// As the headed story spec holds each chapter: at least this share of the
// frames the tier's pass line promises in the window.
const PASS_LINE_SHARE = 0.95;
// While the frames are timed, the page scrolls from the frame's foot at the
// screen's foot to its top past the screen's top and back, one way in this
// time.
const SWEEP_MS = 4_000;
// And a strip opens or closes this often, well over its 520 ms.
const PRESS_MS = 900;
// The page's text is hidden and the veil is off while the field is
// measured, so only the field's own light is in the frame; the veil's plates
// go with it. The strips' covers and pictures are page elements, so they go
// too.
const HIDE_TEXT =
  "header, main, footer, [data-part='veil-plates'], [data-part='scroll-rail'] { visibility: hidden !important; }";
// Inside the frame at least this share of pixels is lit: the mark, each strip
// its pass of it. The development page's line for one pass over the mark
// (e2e/gpu/passes.spec.ts, MARK_LIT). Each run here prints this page's share.
const FRAME_LIT = 0.08;
// At least this share of all the lit pixels is inside the frame: every
// particle joins the mark, and no strip draws outside it.
const FRAME_SHARE = 0.9;
// And no strip of it is dark: each holds a part of the mark.
const STRIP_LIT = 0.03;
// While the frame is leaving the screen, a strip is dark once it shows less
// than this share of the light the whole mark has in the same part of it.
const LIT_AS_WHOLE = 0.5;
// The field lets the mark go once this much of the frame has left the screen
// (story-passes.ts, FRAME_SHARE there).
const LET_GO_AT = 0.25;
const CAPTURE_DIR = process.env.CAPTURE_STUDY_SHOT;

async function openHome(page: Page, setup: TierSetup) {
  if (setup.hideWebGpu) {
    await page.addInitScript(() => {
      Reflect.deleteProperty(Navigator.prototype, "gpu");
    });
  }
  await page.goto("/");
  const field = page.locator(FIELD);
  await expect(field).toHaveAttribute("data-ready", "true", {
    timeout: 90_000,
  });
  expect({
    tier: Number(await field.getAttribute("data-tier")),
    reason: await field.getAttribute("data-tier-reason"),
  }).toEqual({ tier: setup.tier, reason: setup.reason });
  // The passes are the halftone's own steps; the soft look draws none live.
  await expect(field).toHaveAttribute("data-look", "halftone");
  await waitForStory(page);
}

type StripBox = Box & { pass: string; isLive: boolean };

/** Viewport boxes of the frame and of each of its strips. */
function frameBoxes(page: Page): Promise<{ stage: Box; strips: StripBox[] }> {
  return page.locator(PASS_STAGE).evaluate((stage) => {
    const boxOf = (element: Element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x, y, width, height };
    };
    return {
      stage: boxOf(stage),
      strips: [...stage.querySelectorAll<HTMLElement>("[data-pass-strip]")].map(
        (strip) => ({
          ...boxOf(strip),
          pass: strip.dataset.passStrip ?? "",
          isLive: strip.dataset.live !== undefined,
        }),
      ),
    };
  });
}

/**
 * Puts the frame in the middle of the screen and waits until the field has
 * formed the mark, with the tier's passes live and no other.
 */
async function formMark(page: Page, setup: TierSetup): Promise<number> {
  const top = await scrollToPassStage(page);
  await expect(page.locator(VIEWER)).toHaveAttribute("data-drawn", "in", {
    timeout: FORM_TIMEOUT_MS,
  });
  await expect(page.locator(FIELD)).toHaveAttribute(
    "data-chapter",
    "making-of",
  );
  const { strips } = await frameBoxes(page);
  expect(strips.map(({ pass }) => pass)).toEqual([...PASSES]);
  expect(
    strips.filter(({ isLive }) => isLive).map(({ pass }) => pass),
    `the passes tier ${setup.tier} draws live`,
  ).toEqual([...LIVE_PASSES[setup.tier]]);
  return top;
}

/** What the page went through while its frames were timed. */
type Run = { low: number; high: number; drawn: string[]; presses: number };

/**
 * Starts moving the page on every frame between two positions and back, or
 * pressing the strips in turn, while the frames are timed. Returns the stop,
 * which gives what the page went through.
 */
async function startRun(
  page: Page,
  move: { kind: "scroll"; from: number; to: number } | { kind: "strips" },
): Promise<() => Promise<Run>> {
  type Running = Window & { passRun?: { stop: () => Run } };
  await page.evaluate(
    ({ move, sweepMs, pressMs, viewerSelector }) => {
      const viewer = document.querySelector<HTMLElement>(viewerSelector);
      if (viewer === null) throw new Error("The page has no pass viewer");
      const buttons = [
        ...viewer.querySelectorAll<HTMLElement>("[data-pass-strip] button"),
      ];
      const drawn = new Set<string>();
      let low = Number.POSITIVE_INFINITY;
      let high = Number.NEGATIVE_INFINITY;
      let presses = 0;
      let first: number | null = null;
      let frame = 0;
      const step = (now: number) => {
        first ??= now;
        if (move.kind === "scroll") {
          const phase = ((now - first) / sweepMs) % 2;
          const along = phase <= 1 ? phase : 2 - phase;
          window.scrollTo({
            top: Math.round(move.from + (move.to - move.from) * along),
            behavior: "instant",
          });
        } else if (now - first >= presses * pressMs) {
          buttons[presses % buttons.length]?.click();
          presses += 1;
        }
        low = Math.min(low, window.scrollY);
        high = Math.max(high, window.scrollY);
        drawn.add(viewer.dataset.drawn ?? "none");
        frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
      (window as Running).passRun = {
        stop: () => {
          cancelAnimationFrame(frame);
          return { low, high, drawn: [...drawn], presses };
        },
      };
    },
    { move, sweepMs: SWEEP_MS, pressMs: PRESS_MS, viewerSelector: VIEWER },
  );
  return () =>
    page.evaluate(() => {
      const run = (window as Running).passRun;
      if (run === undefined) throw new Error("No run was started");
      return run.stop();
    });
}

function framesText(summary: FrameSummary) {
  return (
    `frames ${summary.frames} median ${summary.medianMs.toFixed(2)} ms ` +
    `p95 ${summary.p95Ms.toFixed(2)} ms longest ${summary.longestMs.toFixed(1)} ms ` +
    `engine ${summary.engineFps.toFixed(2)} fps page ${summary.pageFps.toFixed(2)} fps ` +
    `display interval about ${(1000 / summary.pageFps).toFixed(2)} ms`
  );
}

for (const setup of TIERS) {
  test(`REQ-PERF-06 REQ-TIER-05 REQ-ENG-09 tier ${setup.tier} (${setup.backend}, ${setup.reason}) holds its frame rate at 1280 x 800 with the mark formed and every pass of the tier live, at rest, while the page scrolls past the frame and while its strips open and close`, async ({
    page,
    browserName,
    browser,
  }) => {
    test.setTimeout(240_000 + 3 * (WARM_UP_MS + WINDOW_MS));
    const { errors } = watchErrors(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await openHome(page, setup);
    const facts =
      `making-of tier ${setup.tier} ${setup.backend} reason ${setup.reason} ` +
      `particles ${setup.particles} live passes ${LIVE_PASSES[setup.tier].length}`;
    const stamp = () =>
      `browser ${browserName} ${browser.version()} on ${new Date().toISOString()}`;

    const top = await formMark(page, setup);
    const resting = await measureFrames(page, FIELD);
    console.log(
      `${facts} at rest at 1280 x 800: ${framesText(resting)} ${stamp()}`,
    );

    const timed = async (
      name: string,
      move: Parameters<typeof startRun>[1],
    ) => {
      const stop = await startRun(page, move);
      const summary = await measureFrames(page, FIELD).catch(
        async (error: unknown) => {
          await stop();
          throw error;
        },
      );
      const run = await stop();
      console.log(
        `${facts} ${name} (scroll ${Math.round(run.low)} to ${Math.round(run.high)} px, ` +
          `drawn: ${run.drawn.join(", ")}, ${run.presses} presses) at 1280 x 800: ` +
          `${framesText(summary)} ${stamp()}`,
      );
      return { summary, run };
    };
    const { stage } = await frameBoxes(page);
    const scrolling = await timed("while the page scrolls past the frame", {
      kind: "scroll",
      from: Math.round(top - (800 - stage.height) / 2),
      to: Math.round(top + stage.y + stage.height / 2),
    });
    await formMark(page, setup);
    const opening = await timed("while strips open and close", {
      kind: "strips",
    });
    expect(opening.run.presses, "strips were pressed").toBeGreaterThan(5);
    // The scroll went as far as the mark being let go and forming again. Only
    // a tier with a picture beside its live strips says it is about to go.
    const hasPicture = LIVE_PASSES[setup.tier].length < PASSES.length;
    expect(scrolling.run.drawn.toSorted()).toEqual(
      hasPicture ? ["in", "none", "out"] : ["in", "none"],
    );

    for (const [name, summary] of [
      ["at rest", resting],
      ["while the page scrolls past the frame", scrolling.summary],
      ["while strips open and close", opening.summary],
    ] as const) {
      expect(summary.medianMs, name).toBeLessThanOrEqual(
        PASS_MEDIAN_MS[setup.tier],
      );
      expect(summary.frames, name).toBeGreaterThanOrEqual(
        Math.floor((PASS_LINE_SHARE * WINDOW_MS) / PASS_MEDIAN_MS[setup.tier]),
      );
    }
    expect(errors).toEqual([]);
  });

  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 375, height: 812 },
  ]) {
    test(`REQ-ENG-09 REQ-TIER-05 on tier ${setup.tier} (${setup.backend}) at ${viewport.width} x ${viewport.height} the T7 mark forms in the frame, part of it in every strip, and nothing of it outside, open or not`, async ({
      page,
    }, testInfo) => {
      test.setTimeout(240_000);
      const { errors } = watchErrors(page);
      await page.setViewportSize(viewport);
      // A narrow window on this computer is still a mouse's, so the tier is
      // this setup's own at both sizes.
      await openHome(page, setup);
      await formMark(page, setup);
      await setFieldVeil(page, 0);

      for (const open of [null, "density", "final"] as const) {
        if (open !== null) {
          await page
            .locator(`${VIEWER} [data-pass-strip="${open}"]`)
            .getByRole("button")
            .click();
          await page.waitForTimeout(SETTLE_MS);
        }
        const { stage, strips } = await frameBoxes(page);
        const style = await page.addStyleTag({ content: HIDE_TEXT });
        const png = await page.locator(HOST).screenshot({
          path: testInfo.outputPath(
            `frame-${setup.tier}-${viewport.width}-${open ?? "all"}.png`,
          ),
        });
        await style.evaluate((element) => (element as HTMLElement).remove());
        const whole = await pixelStats(page, png);
        const inside = await pixelStats(page, png, [stage]);
        const litWhole = whole.litShare * whole.pixels;
        const share =
          litWhole === 0 ? 0 : (inside.litShare * inside.pixels) / litWhole;
        const parts: Array<{ pass: string; lit: number }> = [];
        for (const strip of strips) {
          const stats = await pixelStats(page, png, [strip]);
          parts.push({ pass: strip.pass, lit: stats.litShare });
        }
        const line =
          `making-of frame tier ${setup.tier} at ${viewport.width} x ${viewport.height}, ${open ?? "none"} open: ` +
          `${Math.round(stage.width)} px square, lit ${inside.litShare.toFixed(4)} of it, ` +
          `${(share * 100).toFixed(1)}% of the ${Math.round(litWhole)} lit pixels inside it, ` +
          `strips ${parts.map(({ pass, lit }) => `${pass} ${lit.toFixed(4)}`).join(", ")}, ` +
          `brightest ${whole.brightest}`;
        console.log(line);
        testInfo.annotations.push({ type: "making-of", description: line });
        expect(inside.litShare, line).toBeGreaterThan(FRAME_LIT);
        expect(share, line).toBeGreaterThanOrEqual(FRAME_SHARE);
        // A strip pressed narrow by an open one may lie beside the mark.
        if (open === null) {
          for (const { pass, lit } of parts) {
            expect(lit, `${pass}. ${line}`).toBeGreaterThan(STRIP_LIT);
          }
        }
      }
      expect(errors).toEqual([]);
    });
  }

  test(`REQ-ENG-09 REQ-TIER-05 on tier ${setup.tier} (${setup.backend}) the particles fill every strip before the mark counts as formed, and no strip is dark in any picture taken until it is let go`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(240_000);
    const { errors } = watchErrors(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await openHome(page, setup);

    // from and to: the part of the frame's height that was on the screen.
    type Shot = {
      at: string;
      drawn: string;
      from: number;
      to: number;
      png: Buffer;
      parts: Array<{ pass: string; lit: number }>;
    };
    const taken: Shot[] = [];
    let shots = 0;
    const readDrawn = () =>
      page
        .locator(VIEWER)
        .evaluate((it) => (it as HTMLElement).dataset.drawn ?? "none");
    const shoot = async (at: string) => {
      const { stage, strips } = await frameBoxes(page);
      // The part of each strip that is on the screen, while half of it is.
      const top = Math.max(stage.y + stage.height * 0.12, 0);
      const foot = Math.min(stage.y + stage.height * 0.72, 800);
      if (foot - top < stage.height * 0.4) return;
      const before = await readDrawn();
      const png = await page.screenshot();
      // One the mark formed or went in the middle of belongs to neither.
      const drawn = await readDrawn();
      if (drawn !== before) return;
      shots += 1;
      const from = (top - stage.y) / stage.height;
      const to = (foot - stage.y) / stage.height;
      const parts = await stripsLit(png, stage, strips, from, to);
      taken.push({ at, drawn, from, to, png, parts });
    };
    // Between the numbers at the strips' heads and the tags and the names at
    // their feet, so only a pass or a picture counts.
    const stripsLit = async (
      png: Buffer,
      stage: Box,
      strips: StripBox[],
      from: number,
      to: number,
    ) => {
      const parts: Array<{ pass: string; lit: number }> = [];
      for (const strip of strips) {
        const { litShare } = await pixelStats(page, png, [
          {
            x: strip.x + 2,
            y: stage.y + stage.height * from,
            width: strip.width - 4,
            height: stage.height * (to - from),
          },
        ]);
        parts.push({ pass: strip.pass, lit: litShare });
      }
      return parts;
    };

    // In: the particles gather in the strips, with no picture before them.
    await scrollToPassStage(page);
    const until = Date.now() + 6_000;
    while (Date.now() < until) await shoot("the way in");
    await expect(page.locator(VIEWER)).toHaveAttribute("data-drawn", "in");
    // Out and in again, a few pixels at a time over the place it lets go.
    const top = await scrollToPassStage(page);
    const { stage, strips } = await frameBoxes(page);
    const whole = await page.screenshot();
    const edge = stage.y + stage.height * LET_GO_AT;
    for (let past = edge - 30; past <= edge + 6; past += 2) {
      await page.evaluate(
        (y) => window.scrollTo({ top: y, behavior: "instant" }),
        top + past,
      );
      await shoot("the way out");
    }
    await scrollToPassStage(page);
    for (let shot = 0; shot < 12; shot += 1) await shoot("back in");

    // Each strip against the whole mark in the same part of the frame: the
    // point strip holds the T's arm alone, which is the first thing to leave
    // the screen, so a strip may show little and still show all there is.
    const held = taken.filter(({ drawn }) => drawn !== "none");
    const dark: string[] = [];
    let least = { share: Number.POSITIVE_INFINITY, name: "none" };
    let compared = 0;
    for (const [index, { at, from, to, png, parts }] of held.entries()) {
      const due = await stripsLit(whole, stage, strips, from, to);
      for (const [strip, { pass, lit }] of parts.entries()) {
        const full = due[strip]?.lit ?? 0;
        if (full <= STRIP_LIT) continue;
        compared += 1;
        const share = lit / full;
        if (share < least.share) least = { share, name: `${pass} on ${at}` };
        if (share >= LIT_AS_WHOLE) continue;
        dark.push(`${at} ${pass}`);
        // A dark one is kept, so a failure can be looked at.
        writeFileSync(testInfo.outputPath(`dark-${index}.png`), png);
      }
    }
    const first = taken.findIndex(({ drawn }) => drawn === "in");
    const filled = [...(taken[first - 1]?.parts ?? [])].sort(
      (a, b) => a.lit - b.lit,
    )[0];
    const line =
      `making-of strips tier ${setup.tier}: ${shots} pictures, ${first} before the mark had formed, ` +
      `the last of them with its darkest strip ${filled?.pass} at ${filled?.lit.toFixed(4)}; ` +
      `${compared} strips compared with the whole mark, the darkest at ${(least.share * 100).toFixed(1)}% of it, ${least.name}; ` +
      `under the line: ${dark.join(", ")}`;
    console.log(line);
    testInfo.annotations.push({ type: "making-of", description: line });
    expect(held.length, line).toBeGreaterThan(15);
    expect(compared, line).toBeGreaterThanOrEqual(held.length * 4);
    expect(filled?.lit ?? 0, line).toBeGreaterThan(STRIP_LIT);
    expect(dark, line).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test.describe("study screenshot", () => {
  test.use({ deviceScaleFactor: 2 });

  test("REQ-CNT-03 captures the field chapter's wordmark on tier 1 for the study's screenshot", async ({
    page,
  }) => {
    test.skip(
      CAPTURE_DIR === undefined,
      "Set CAPTURE_STUDY_SHOT to a folder to capture",
    );
    if (CAPTURE_DIR === undefined) return;
    await page.setViewportSize({ width: 1280, height: 800 });
    const [tier1] = TIERS;
    await openHome(page, tier1);
    await scrollToPlace(page, {
      chapter: "bloom",
      progress: calmProgress("bloom", 0),
    });
    await page.waitForTimeout(SETTLE_MS);
    await expect(page.locator(FIELD)).toHaveAttribute("data-chapter", "bloom");
    mkdirSync(CAPTURE_DIR, { recursive: true });
    const path = join(CAPTURE_DIR, "field-1280.png");
    await page.screenshot({ path });
    console.log(`making-of shot saved: ${path}`);
  });
});
