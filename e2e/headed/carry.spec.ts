import { expect, test, type Locator, type Page } from "@playwright/test";

import { heroCopy, STATIC_TIER } from "../../src/content/hero";
import {
  CARRY_GATHER_MS,
  CARRY_REFORM_MS,
  CARRY_SCATTER_MS,
} from "../../src/engine/story";
import { median, percentile } from "../../src/engine/tier/probe";
import {
  CARRY_FADE_MS,
  CARRY_MARGIN_MS,
  CARRY_REVEAL_FROM_MS,
  CARRY_REVEAL_MS,
} from "../../src/lib/carry";
import { PASS_MEDIAN_MS, watchErrors } from "../gpu/frame-times";
import { waitForHandlers, withSoundHintSeen } from "../support/interface";
import {
  fieldLight,
  grown,
  shareIn,
  type Light,
  type LightBox,
} from "../support/light";
import { withCalmKey, withoutLoader } from "../support/loader";
import { quietServices } from "../support/quiet";
import {
  asTier2,
  asTier3,
  CANVAS,
  ENGINE_CANVASES,
  FIELD,
  waitForFieldShown,
} from "../support/tiers";

// The field carries the move (REQ-MOT-02, REQ-MOT-03) on the production
// build, headed, on this machine's GPU: tier 1, and tier 2 forced by hiding
// WebGPU. Leaving home the light scatters out of the hero's dot over the new
// page and the field's wrapper hides after the move; opening a study from a
// home row lands the light in the study title's box, and in the picture's
// at 1280 px; coming home the light gathers back into the dot; the frame
// rate holds through each move; tier 3 and calm mode only fade. Every tab
// opens "/" with no loader cover and with the analytics card answered.
test.beforeEach(async ({ context }) => {
  await withoutLoader(context);
  await quietServices(context);
  await withSoundHintSeen(context);
});

const HERO = heroCopy(STATIC_TIER);
const LIVE_TIERS = [1, 2] as const;
type LiveTier = (typeof LIVE_TIERS)[number];

// Round the hero's dot: its disc, rings and the brightest of its halo, as
// e2e/gpu/carry.spec.ts measures it on the development page.
const DOT_REACH_PX = 64;
// Round a re-form's boxes: the glow's blur and the halftone's cells reach
// this far past the letters (e2e/gpu/carry.spec.ts).
const BOX_MARGIN_PX = 24;
// When the particles have landed and the real title has not yet faded in
// far: 0.96 s after the re-form was sent (on the development page they had landed by 0.91 s).
const LANDED_MS = 960;
// What a click and the new page's commit take before a carry starts.
const PRESS_MS = 200;

type CarryMark = {
  at: number;
  carry: string | null;
  hidden: boolean;
  /** Durations of the wrapper's own fades running then (Web Animations). */
  fades: number[];
  path: string;
};

/**
 * Records, on the page's clock, every change of the wrapper's hidden state
 * and of data-carry, the hold the page keeps it shown for (lib/carry.ts),
 * and marks the canvas, so a test can tell the same one is kept.
 */
async function watchCarry(page: Page): Promise<void> {
  await page.evaluate(
    ({ field, canvas }) => {
      const wrapper = document.querySelector<HTMLElement>(field);
      if (wrapper === null) throw new Error(`Nothing matches ${field}`);
      const marks: CarryMark[] = [];
      Object.defineProperty(window, "__carryMarks", {
        value: marks,
        configurable: true,
      });
      const note = () =>
        marks.push({
          at: performance.now(),
          carry: wrapper.getAttribute("data-carry"),
          hidden: wrapper.hasAttribute("hidden"),
          fades: wrapper
            .getAnimations()
            .filter(
              (animation) =>
                !(animation instanceof CSSTransition) &&
                !(animation instanceof CSSAnimation),
            )
            .map(
              (animation) =>
                Number(animation.effect?.getTiming().duration) || 0,
            ),
          path: location.pathname,
        });
      note();
      new MutationObserver(note).observe(wrapper, {
        attributes: true,
        attributeFilter: ["hidden", "data-carry"],
      });
      const element = document.querySelector(canvas);
      if (element !== null) {
        Object.defineProperty(element, "__kept", { value: true });
      }
    },
    { field: FIELD, canvas: CANVAS },
  );
}

function readMarks(page: Page): Promise<CarryMark[]> {
  return page.evaluate(
    () =>
      (window as Window & { __carryMarks?: CarryMark[] }).__carryMarks ?? [],
  );
}

/** The first mark that holds this carry. */
async function markOf(page: Page, carry: string): Promise<CarryMark> {
  await expect
    .poll(
      async () => (await readMarks(page)).some((mark) => mark.carry === carry),
      {
        message: `the wrapper is held for a ${carry}`,
        timeout: 10_000,
      },
    )
    .toBe(true);
  const found = (await readMarks(page)).find((mark) => mark.carry === carry);
  if (found === undefined) throw new Error(`No ${carry} mark`);
  return found;
}

/** Waits until the page's clock passes a moment. */
async function untilPageTime(page: Page, at: number): Promise<void> {
  await page.waitForFunction((moment) => performance.now() >= moment, at);
}

function canvasKept(page: Page): Promise<boolean> {
  return page
    .locator(CANVAS)
    .evaluate(
      (element) => (element as Element & { __kept?: boolean }).__kept === true,
    );
}

async function openHome(page: Page, tier: LiveTier | 3): Promise<void> {
  if (tier === 2) await asTier2(page);
  if (tier === 3) await asTier3(page);
  await page.goto("/");
  const report = await waitForFieldShown(page);
  expect(report.tier, "the tier forced").toBe(tier);
  // Let the dot settle, as the development page's spec does.
  await page.waitForTimeout(1_500);
}

async function boxOf(locator: Locator): Promise<LightBox> {
  const box = await locator.boundingBox();
  if (box === null) throw new Error(`${locator} has no box`);
  return box;
}

async function dotBox(page: Page): Promise<LightBox> {
  const box = await boxOf(page.locator('[data-stage="dot"]'));
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  return {
    x: x - DOT_REACH_PX,
    y: y - DOT_REACH_PX,
    width: 2 * DOT_REACH_PX,
    height: 2 * DOT_REACH_PX,
  };
}

async function press(link: Locator): Promise<void> {
  await waitForHandlers(link);
  await link.click();
}

function seeTheWork(page: Page): Locator {
  return page.getByRole("link", { name: HERO.primaryAction, exact: true });
}

function rowLink(page: Page): Locator {
  return page
    .locator('article[aria-labelledby="study-coup-online"]')
    .locator('a[href="/work/coup-online"]');
}

/** Scrolls the Coup Online row up and gives its shape time to form. */
async function showRow(page: Page): Promise<void> {
  await page
    .locator(
      'article[aria-labelledby="study-coup-online"] [data-stage="frame"]',
    )
    .scrollIntoViewIfNeeded();
  await page.waitForTimeout(2_500);
}

/** The share of the viewport a box covers. */
function areaShare(page: Page, box: LightBox): number {
  const view = page.viewportSize();
  if (view === null) throw new Error("No viewport size");
  return (box.width * box.height) / (view.width * view.height);
}

const round = (value: number) => Math.round(value * 1000) / 1000;

function report(name: string, light: Light, shares: number[]) {
  return `${name}: total ${round(light.total)}, shares ${shares.map(round).join(" ")}`;
}

/** The wrapper hides once the hold ends, and not before the carry's length. */
async function expectHiddenAfter(
  page: Page,
  from: CarryMark,
  lengthMs: number,
) {
  await expect(page.locator(FIELD)).toBeHidden({ timeout: lengthMs + 5_000 });
  const marks = await readMarks(page);
  const hidden = marks.find((mark) => mark.at > from.at && mark.hidden);
  expect(hidden, "the wrapper hid").toBeDefined();
  expect(hidden?.carry ?? null, "and the hold ended").toBeNull();
  const after = (hidden?.at ?? 0) - from.at;
  expect(after, "hidden once the carry has played").toBeGreaterThanOrEqual(
    lengthMs,
  );
  expect(after, "and soon after").toBeLessThan(
    lengthMs + CARRY_MARGIN_MS + 1_000,
  );
}

for (const tier of LIVE_TIERS) {
  test(`REQ-MOT-03 REQ-ENG-01 leaving home on tier ${tier} the light scatters out of the hero's dot over the new page, then the field's wrapper hides with its canvas kept`, async ({
    page,
  }) => {
    test.setTimeout(150_000);
    const { errors } = watchErrors(page);
    await openHome(page, tier);
    const dot = await dotBox(page);
    const before = await fieldLight(page, [dot]);
    await watchCarry(page);

    await press(seeTheWork(page));
    const scatter = await markOf(page, "scatter");
    expect(scatter.path, "held on the new page").toBe("/work");
    await untilPageTime(page, scatter.at + 300);
    const flying = await fieldLight(page, [dot]);
    console.log(
      `carry tier ${tier} leave: ${report("before", before, [shareIn(before, 0)])}; ${report("0.3 s", flying, [shareIn(flying, 0)])}`,
    );
    // On the site's hero the dot's box holds about a fifth of the light (0.22
    // on tier 1), the rest the flow and the sprinkle: many times its share of
    // the screen.
    expect(
      shareIn(before, 0),
      "at rest the light is in the dot",
    ).toBeGreaterThan(Math.max(0.1, 5 * areaShare(page, dot)));
    expect(flying.total, "the field draws on /work").toBeGreaterThan(0);
    expect(shareIn(flying, 0), "the light has left the dot").toBeLessThan(
      shareIn(before, 0) / 2,
    );
    expect(
      flying.total - (flying.inside[0] ?? 0),
      "and spread out round it",
    ).toBeGreaterThan(before.total - (before.inside[0] ?? 0));

    await expectHiddenAfter(page, scatter, CARRY_SCATTER_MS);
    expect(await canvasKept(page), "the canvas is kept").toBe(true);
    expect(errors).toEqual([]);
  });

  test(`REQ-MOT-03 coming home on tier ${tier} after a scatter the light gathers back into the hero's dot, the canvas kept`, async ({
    page,
  }) => {
    test.setTimeout(150_000);
    const { errors } = watchErrors(page);
    await openHome(page, tier);
    const dot = await dotBox(page);
    const before = await fieldLight(page, [dot]);
    await watchCarry(page);
    await press(seeTheWork(page));
    const scatter = await markOf(page, "scatter");
    await expectHiddenAfter(page, scatter, CARRY_SCATTER_MS);

    await press(page.getByRole("link", { name: "T7SEN, home", exact: true }));
    await page.waitForURL((url) => url.pathname === "/");
    const marks = await readMarks(page);
    const shown = marks.find(
      (mark) => mark.at > scatter.at && !mark.hidden && mark.path === "/",
    );
    expect(shown, "the wrapper shows again at home").toBeDefined();
    expect(shown?.fades, "and fades in").toContain(CARRY_FADE_MS);
    const arrived = shown?.at ?? 0;
    await untilPageTime(page, arrived + 400);
    const gathering = await fieldLight(page, [dot]);
    await untilPageTime(page, arrived + CARRY_GATHER_MS + 600);
    const back = await fieldLight(page, [dot]);
    console.log(
      `carry tier ${tier} home: ${report("before", before, [shareIn(before, 0)])}; ${report("0.4 s", gathering, [shareIn(gathering, 0)])}; ${report("back", back, [shareIn(back, 0)])}`,
    );
    // At 0.4 s of 1.4 the dot's own particles are still on their way in: a
    // gather that did nothing would have the light in the dot already.
    expect(
      gathering.inside[0] ?? 0,
      "the light is still coming in at 0.4 s",
    ).toBeLessThan((back.inside[0] ?? 0) / 2);
    expect(back.total, "the field is lit again").toBeGreaterThan(0);
    expect(shareIn(back, 0), "the light is back in the dot").toBeGreaterThan(
      shareIn(before, 0) * 0.8,
    );
    expect(await canvasKept(page), "the same canvas").toBe(true);
    expect(errors).toEqual([]);
  });

  test(`REQ-MOT-03 going back home on tier ${tier} while the field still scatters keeps it on screen: no fade from nothing`, async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await openHome(page, tier);
    await watchCarry(page);
    await press(seeTheWork(page));
    const scatter = await markOf(page, "scatter");
    await page.goBack();
    await page.waitForURL((url) => url.pathname === "/");
    const marks = (await readMarks(page)).filter(
      (mark) => mark.at > scatter.at,
    );
    const ended = marks.find((mark) => mark.carry === null);
    expect(ended, "the hold ended").toBeDefined();
    expect(
      (ended?.at ?? Infinity) - scatter.at,
      "while the scatter still played",
    ).toBeLessThan(CARRY_SCATTER_MS);
    expect(
      marks.filter((mark) => mark.hidden),
      "never hidden",
    ).toEqual([]);
    expect(
      marks.flatMap((mark) => mark.fades),
      "no fade in",
    ).toEqual([]);
    await expect(page.locator(FIELD)).toHaveCSS("opacity", "1");
  });

  test(`REQ-MOT-02 opening a study from a home row on tier ${tier} lands the light in the study title's box and the picture's box at 1280 px, then shows the real title`, async ({
    page,
  }) => {
    test.setTimeout(150_000);
    const { errors } = watchErrors(page);
    await openHome(page, tier);
    await showRow(page);
    await watchCarry(page);

    await press(rowLink(page));
    const reform = await markOf(page, "reform");
    expect(reform.path).toBe("/work/coup-online");
    const title = page.locator("[data-carry-title]");
    const picture = page.locator("[data-carry-picture]");
    expect(
      await title.evaluate((element) => getComputedStyle(element).opacity),
      "the real title waits for the particles",
    ).toBe("0");
    const titleBox = grown(await boxOf(title), BOX_MARGIN_PX);
    const pictureBox = await picture.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const bottom = Math.min(box.bottom, window.innerHeight);
      return {
        x: box.left,
        y: box.top,
        width: box.width,
        height: bottom - box.top,
      };
    });
    expect(
      pictureBox.height,
      "the picture is on the first screen",
    ).toBeGreaterThan(96);
    await untilPageTime(page, reform.at + LANDED_MS);
    const landed = await fieldLight(page, [
      titleBox,
      grown(pictureBox, BOX_MARGIN_PX),
    ]);
    const union = landed.total > 0 ? landed.union / landed.total : 0;
    console.log(
      `carry tier ${tier} re-form 1280: ${report("landed", landed, [shareIn(landed, 0), shareIn(landed, 1), union])}`,
    );
    expect(landed.total, "the field draws on the study page").toBeGreaterThan(
      0,
    );
    expect(union, "the light is in the two boxes").toBeGreaterThan(0.85);
    expect(shareIn(landed, 0), "some in the title's").toBeGreaterThan(0.05);
    expect(shareIn(landed, 1), "some in the picture's").toBeGreaterThan(0.2);

    await untilPageTime(
      page,
      reform.at + CARRY_REVEAL_FROM_MS + CARRY_REVEAL_MS + 300,
    );
    await expect(title).toHaveCSS("opacity", "1");
    await expect(picture).toHaveCSS("opacity", "1");
    await expectHiddenAfter(page, reform, CARRY_REFORM_MS);
    expect(errors).toEqual([]);
  });

  test.describe("at 375 px", () => {
    test.use({ viewport: { width: 375, height: 812 } });

    test(`REQ-MOT-02 opening a study from a home row on tier ${tier} at 375 px lands the light in the study title's box alone, the picture being below the first screen`, async ({
      page,
    }) => {
      test.setTimeout(150_000);
      const { errors } = watchErrors(page);
      await openHome(page, tier);
      await showRow(page);
      await watchCarry(page);

      await press(rowLink(page));
      const reform = await markOf(page, "reform");
      const title = page.locator("[data-carry-title]");
      const titleBox = grown(await boxOf(title), BOX_MARGIN_PX);
      await untilPageTime(page, reform.at + LANDED_MS);
      const landed = await fieldLight(page, [titleBox]);
      console.log(
        `carry tier ${tier} re-form 375: ${report("landed", landed, [shareIn(landed, 0)])}`,
      );
      expect(landed.total, "the field draws on the study page").toBeGreaterThan(
        0,
      );
      // 70 percent of the particles have no point when the picture is off the
      // screen and drift as they fade, so the title's box holds about half the
      // light at this moment (0.48 on tier 1), well above its share of the
      // screen.
      expect(
        shareIn(landed, 0),
        "the light is in the title's box",
      ).toBeGreaterThan(Math.max(0.3, 2 * areaShare(page, titleBox)));
      await expectHiddenAfter(page, reform, CARRY_REFORM_MS);
      expect(errors).toEqual([]);
    });
  });

  test(`REQ-PERF-06 REQ-MOT-02 REQ-MOT-03 the frame rate holds on tier ${tier} through a scatter, a gather and a re-form`, async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await openHome(page, tier);
    // Counted from just before the press, so the window holds the move and
    // not the page at rest before it.
    const during = async (link: Locator, windowMs: number) => {
      await waitForHandlers(link);
      await page.evaluate((length) => {
        const deltas: number[] = [];
        Object.defineProperty(window, "__moveFrames", {
          value: deltas,
          configurable: true,
        });
        let start: number | null = null;
        let last = 0;
        const tick = (now: number) => {
          if (start === null) start = now;
          else deltas.push(now - last);
          last = now;
          if (now - start < length) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }, windowMs + PRESS_MS);
      await link.click();
      await page.waitForTimeout(windowMs + PRESS_MS + 300);
      const deltas = await page.evaluate(
        () =>
          (window as Window & { __moveFrames?: number[] }).__moveFrames ?? [],
      );
      return {
        frames: deltas.length,
        medianMs: median(deltas),
        p95Ms: percentile(deltas, 0.95),
        longestMs: Math.max(...deltas),
      };
    };

    const moves = [
      {
        name: "scatter",
        ready: () => Promise.resolve(),
        link: seeTheWork(page),
        windowMs: CARRY_SCATTER_MS,
      },
      {
        name: "gather",
        ready: () => expect(page.locator(FIELD)).toBeHidden({ timeout: 5_000 }),
        link: page.getByRole("link", { name: "T7SEN, home", exact: true }),
        windowMs: CARRY_GATHER_MS,
      },
      {
        name: "re-form",
        ready: async () => {
          await page.waitForTimeout(CARRY_GATHER_MS);
          await showRow(page);
        },
        link: rowLink(page),
        windowMs: CARRY_REFORM_MS,
      },
    ];
    await watchCarry(page);
    for (const move of moves) {
      await move.ready();
      const since = await page.evaluate(() => performance.now());
      const frames = await during(move.link, move.windowMs);
      // A gather has no hold of its own, so it is known by the wrapper
      // showing again at home.
      const carry = move.name === "scatter" ? "scatter" : "reform";
      const mark = (await readMarks(page)).find(
        (each) =>
          each.at >= since &&
          (move.name === "gather"
            ? !each.hidden && each.path === "/"
            : each.carry === carry),
      );
      expect(mark, `${move.name}: it ran while counted`).toBeDefined();
      console.log(
        `carry tier ${tier} frames ${move.name}: ${JSON.stringify(frames)}`,
      );
      expect(frames.frames, `${move.name}: frames drawn`).toBeGreaterThan(10);
      expect(frames.medianMs, `${move.name}: median frame`).toBeLessThanOrEqual(
        PASS_MEDIAN_MS[tier],
      );
    }
  });
}

test("REQ-MOT-02 REQ-MOT-03 REQ-TIER-03 on tier 3 the still only fades out leaving home and in again coming home, with no canvas", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openHome(page, 3);
  await expect(page.locator(ENGINE_CANVASES)).toHaveCount(0);
  await watchCarry(page);

  await press(seeTheWork(page));
  const fade = await markOf(page, "fade");
  expect(fade.fades, "the still fades out").toContain(CARRY_FADE_MS);
  await expectHiddenAfter(page, fade, CARRY_FADE_MS);
  expect(
    (await readMarks(page))
      .map(({ carry }) => carry)
      .filter((carry) => carry !== null && carry !== "fade"),
    "nothing scatters or re-forms",
  ).toEqual([]);

  await press(page.getByRole("link", { name: "T7SEN, home", exact: true }));
  await page.waitForURL((url) => url.pathname === "/");
  const shown = (await readMarks(page)).find(
    (mark) => mark.at > fade.at && !mark.hidden && mark.path === "/",
  );
  expect(shown?.fades, "the still fades in").toContain(CARRY_FADE_MS);
  await expect(
    page.locator(FIELD).locator('img[data-part="still"]'),
  ).toBeVisible();
  await expect(page.locator(ENGINE_CANVASES)).toHaveCount(0);
});

test("REQ-MOT-02 REQ-MOT-03 REQ-A11Y-03 in calm mode the field only fades, and a study opened from a home row shows its title from the start", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await withCalmKey(page);
  await openHome(page, 1);
  await expect(page.locator("html")).toHaveAttribute("data-calm", "");
  await watchCarry(page);

  await press(seeTheWork(page));
  const fade = await markOf(page, "fade");
  expect(fade.fades, "the field fades out").toContain(CARRY_FADE_MS);
  await expectHiddenAfter(page, fade, CARRY_FADE_MS);

  await press(page.getByRole("link", { name: "T7SEN, home", exact: true }));
  await page.waitForURL((url) => url.pathname === "/");
  await expect(page.locator(FIELD)).toBeVisible();
  const shown = (await readMarks(page)).find(
    (mark) => mark.at > fade.at && !mark.hidden && mark.path === "/",
  );
  expect(shown?.fades, "the field fades in").toContain(CARRY_FADE_MS);
  await showRow(page);
  // The study title's opacity on every frame from the press on.
  await page.evaluate(() => {
    const seen: string[] = [];
    Object.defineProperty(window, "__titleSeen", {
      value: seen,
      configurable: true,
    });
    const started = performance.now();
    const tick = () => {
      const title = document.querySelector("[data-carry-title]");
      if (title !== null) {
        const opacity = getComputedStyle(title).opacity;
        if (!seen.includes(opacity)) seen.push(opacity);
      }
      if (performance.now() - started < 2_500) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await press(rowLink(page));
  await page.waitForURL((url) => url.pathname === "/work/coup-online");
  await page.waitForTimeout(2_000);
  const seen = await page.evaluate(
    () => (window as Window & { __titleSeen?: string[] }).__titleSeen ?? [],
  );
  expect(seen, "the title shows from the start").toEqual(["1"]);
  expect(
    (await readMarks(page))
      .map(({ carry }) => carry)
      .filter((carry) => carry !== null && carry !== "fade"),
    "nothing scatters, re-forms or waits to",
  ).toEqual([]);
});
