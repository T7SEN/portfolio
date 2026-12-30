import { expect, test, type Locator, type Page } from "@playwright/test";

import { PASS_STILLS } from "../src/components/home/pass-stills";
import { pages } from "../src/content/pages";
import { passPosition, passViewer } from "../src/content/passes";
import { paletteCopy } from "../src/content/palette";
import { LIVE_PASSES, PASSES, type PassId } from "../src/engine/story";
import { expectNoAxeViolations } from "./support/axe";
import {
  DIALOG_CODE_MS,
  paletteDialog,
  paletteInput,
  paletteRow,
  waitForHydration,
  withSoundHintSeen,
} from "./support/interface";
import { withCalmKey, withoutLoader } from "./support/loader";
import { quietServices } from "./support/quiet";
import {
  calmToggle,
  focusedView,
  LENIS_CLASS,
  PASS_STAGE,
  scrollAtRest,
  scrollPositionsFor,
  scrollToPassStage,
  STORY_TIMEOUT_MS,
  waitForStory,
} from "./support/story";
import {
  asTier2,
  asTier3,
  ENGINE_TIMEOUT_MS,
  FIELD,
  FIELD_FOLLOW_MS,
  waitForField,
} from "./support/tiers";

// Every tab opens the home page with no loader cover: withoutLoader
// serves each page with its inline script emptied, as a blocked script
// leaves it. e2e/loader.spec.ts covers the cover (REQ-LOAD-01).
test.beforeEach(async ({ context }) => {
  await withoutLoader(context);
  await quietServices(context);
  // The first visit's sound hint comes and goes on its own, and a scan must
  // not land in its fade.
  await withSoundHintSeen(context);
});

// The making-of chapter's pass viewer (REQ-ENG-09) at 1280 and 375: one
// frame, in which the field forms the T7 mark, cut into five strips, each
// drawn as its own render pass (home/pass-viewer.tsx, D-259). It runs on each
// tier the gate can reach: a tier 1 field needs a GPU that passes the probe,
// so the desktop's own choice runs as it is and the test checks the tier it
// got. Phones always get tier 2 (REQ-TIER-02), so their own choice is the
// forced tier 2 case. What the field draws in a live strip is measured headed
// (e2e/headed/making-of.spec.ts); here the page's own marks are read.

const VIEWER = "[data-pass-viewer]";
const PICTURE = 'img[data-part="pass-picture"]';
const COVER = '[data-part="pass-cover"]';
const NAMES = '[data-part="pass-names"]';
// Layout rounds to fractions of a pixel, and each measure is rounded again.
const TOLERANCE_PX = 2;
// The field forms the mark while this much of the frame is on the screen
// (story-passes.ts, FRAME_SHARE).
const FRAME_SHARE = 0.75;
// A finger's target (REQ-A11Y-05).
const TARGET_PX = 44;
const SETTLE_MS = 5_000;
const PICTURE_LOAD_MS = 10_000;
// The mark forms over the page's own frames, each counted for at most a
// thirtieth of a second (mark-hold.ts), so a busy machine takes far longer
// than MARK_FORM_MS.
const FORM_TIMEOUT_MS = 60_000;
// Long enough for a snap, a pin or a settle to move the page.
const STILL_PAGE_MS = 1_500;

type Setup = {
  name: string;
  force: ((page: Page) => Promise<void>) | null;
  tiers: readonly number[];
  desktopOnly: boolean;
};

const SETUPS: readonly Setup[] = [
  { name: "the probe's tier", force: null, tiers: [1, 2], desktopOnly: true },
  { name: "forced tier 2", force: asTier2, tiers: [2], desktopOnly: false },
  { name: "forced tier 3", force: asTier3, tiers: [3], desktopOnly: false },
];

function livePasses(tier: number): readonly PassId[] {
  return tier === 1 || tier === 2 ? LIVE_PASSES[tier] : [];
}

function stripButton(page: Page, pass: PassId): Locator {
  return page
    .locator(`${VIEWER} [data-pass-strip="${pass}"]`)
    .getByRole("button", {
      name: `${passPosition(pass)}: ${passViewer.passes[pass].title}`,
      exact: true,
    });
}

function nameButton(page: Page, pass: PassId): Locator {
  return page.locator(`${NAMES} [data-pass-name="${pass}"]`);
}

function wordsOf(page: Page, pass: PassId): Locator {
  return page.locator(`${VIEWER} [data-pass-words="${pass}"]`);
}

/** Opens the home page and waits until its field and its story run. */
async function openHome(page: Page): Promise<number> {
  await page.goto("/");
  const { tier } = await waitForField(page);
  await waitForStory(page);
  return tier;
}

/** Which passes the page says the field draws now, in the page's order. */
function liveStrips(page: Page): Promise<string[]> {
  return page
    .locator(`${VIEWER} [data-pass-face][data-live]`)
    .evaluateAll((faces) =>
      faces.map((face) => (face as HTMLElement).dataset.passFace ?? ""),
    );
}

/** Waits until the mark has formed in the frame. */
async function waitForDrawn(page: Page) {
  await expect(page.locator(VIEWER)).toHaveAttribute("data-drawn", "in", {
    timeout: FORM_TIMEOUT_MS,
  });
}

async function expectPicturesShown(
  page: Page,
  passes: readonly PassId[] = PASSES,
) {
  for (const pass of passes) {
    await expect(
      page.locator(`${VIEWER} [data-pass-strip="${pass}"] ${PICTURE}`),
      `the ${pass} picture`,
    ).toHaveAttribute("data-state", "shown", { timeout: PICTURE_LOAD_MS });
  }
}

function pageOverflow(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
}

type StripFrame = {
  pass: string;
  live: boolean;
  /** Of the cover over the field: its ground, its name and its picture. */
  cover: number;
  picture: string;
  /** Of the picture over the cover's ground and name. */
  shown: number;
};

type ViewerFrame = {
  at: number;
  drawn: string;
  /** Enough of the frame is on the screen for the field to form the mark. */
  stands: boolean;
  strips: StripFrame[];
};

/** Reads the frame and its strips on every frame the page draws. */
async function recordFrames(page: Page) {
  await page.evaluate(
    ({ viewer, stage, cover, picture, share, slack }) => {
      const frames: unknown[] = [];
      let isStopped = false;
      const read = () => {
        const root = document.querySelector<HTMLElement>(viewer);
        const box = root?.querySelector(stage)?.getBoundingClientRect();
        if (root && box) {
          frames.push({
            at: performance.now(),
            drawn: root.dataset.drawn ?? "none",
            stands:
              Math.min(box.bottom, innerHeight) - Math.max(box.top, 0) >=
              box.height * share - slack,
            strips: [
              ...root.querySelectorAll<HTMLElement>("[data-pass-strip]"),
            ].map((strip) => {
              const over = strip.querySelector(cover);
              const image = strip.querySelector<HTMLElement>(picture);
              return {
                pass: strip.dataset.passStrip,
                live: "live" in strip.dataset,
                cover:
                  over === null ? 0 : Number(getComputedStyle(over).opacity),
                picture: image?.dataset.state ?? "none",
                shown:
                  image === null ? 0 : Number(getComputedStyle(image).opacity),
              };
            }),
          });
        }
        if (!isStopped) requestAnimationFrame(read);
      };
      requestAnimationFrame(read);
      Object.assign(window, {
        passFrames: () => {
          isStopped = true;
          return frames;
        },
      });
    },
    {
      viewer: VIEWER,
      stage: PASS_STAGE,
      cover: COVER,
      picture: PICTURE,
      share: FRAME_SHARE,
      slack: TOLERANCE_PX,
    },
  );
}

function readFrames(page: Page): Promise<ViewerFrame[]> {
  return page.evaluate(() => {
    const { passFrames } = window as unknown as {
      passFrames?: () => ViewerFrame[];
    };
    if (passFrames === undefined) throw new Error("No recording was started");
    return passFrames();
  });
}

/**
 * How long a picture may take to go once the field draws in its place: the
 * longest fade (pass-strip.tsx, 300 ms) and a slow frame each side of it.
 */
const PICTURE_GONE_MS = 600;
/**
 * How much of a picture beside live strips may be left when the field lets
 * the mark go. The fade and the timer it is waited for with are both 150 ms,
 * and the fade can start a frame after the timer.
 */
const PICTURE_LEFT_AT_MOST = 0.1;

/**
 * Every strip shows what it says, on every frame. Where the field draws no
 * strip (calm, tier 3, a lost device) each keeps its picture whole. Where it
 * draws them, a live strip shows no picture at any time: one there from
 * before goes in a single fade and none comes in, so the particles are seen
 * going in. A pass its tier leaves out shows its picture only while the mark
 * stands formed. The recorder may read a frame before the page has answered
 * that frame's scroll, so a mark held too long counts from two frames running.
 */
function expectStripsTrue(frames: readonly ViewerFrame[], live: string[]) {
  expect(frames.length, "frames recorded").toBeGreaterThan(5);
  const faults: string[] = [];
  const last = new Map<
    string,
    { mode: string; since: number; cover: number }
  >();
  for (const { at, drawn, strips } of frames) {
    const isDrawing = strips.some((strip) => strip.live);
    for (const strip of strips) {
      const { pass, cover } = strip;
      const mode = !isDrawing
        ? "picture"
        : strip.live
          ? "live"
          : drawn === "none"
            ? "field"
            : "beside";
      const before = last.get(pass);
      const since = before?.mode === mode ? before.since : at;
      last.set(pass, { mode, since, cover });
      const fault = (what: string) =>
        faults.push(`${pass} at ${Math.round(at)}: ${what}, cover ${cover}`);
      if (strip.live && !live.includes(pass)) {
        fault("live on a tier that leaves it out");
      }
      if (mode === "picture" && cover < 1) fault("its picture is not whole");
      if (mode !== "live" && mode !== "field") continue;
      if (before?.mode === mode && cover > before.cover) {
        fault("a picture coming in where the field draws");
      }
      if (cover > 0 && at - since > PICTURE_GONE_MS) {
        fault("a picture left where the field draws");
      }
      if (before?.mode === "beside" && cover > PICTURE_LEFT_AT_MOST) {
        fault("the mark let go under its picture");
      }
    }
  }
  expect(faults).toEqual([]);
  // The mark is held as formed only while enough of the frame is in view.
  const loose = frames.filter(
    (frame, index) =>
      frame.drawn === "in" &&
      !frame.stands &&
      frames[index - 1]?.stands === false,
  );
  expect(
    loose.map(({ at }) => at),
    "the mark counted as formed with too little of the frame on the screen",
  ).toEqual([]);
  // A picture that has not been decoded is never seen, whole or in part.
  const early = frames.flatMap(({ at, strips }) =>
    strips
      .filter(({ picture, shown }) => picture === "waiting" && shown > 0)
      .map(({ pass }) => `${pass} at ${at}`),
  );
  expect(early, "a picture shown before it was decoded").toEqual([]);
}

/**
 * The veil's plates that would darken the frame: each whose box lies over it
 * and is not cut away there. A plate keeps its box where only its soft edge
 * is cut, so a cut one counts as clear.
 */
function platesOverFrame(page: Page): Promise<string[]> {
  return page.locator(PASS_STAGE).evaluate((stage) => {
    const frame = stage.getBoundingClientRect();
    return [
      ...document.querySelectorAll<HTMLElement>(
        "[data-part='veil-plates'] > *",
      ),
    ].flatMap((plate) => {
      const box = plate.getBoundingClientRect();
      // Its soft edge reaches this far past its box (PLATE_SOFT).
      const soft = 80;
      const isOver =
        box.left < frame.right + soft &&
        box.right > frame.left - soft &&
        box.top < frame.bottom + soft &&
        box.bottom > frame.top - soft;
      return isOver && getComputedStyle(plate).clipPath === "none"
        ? [
            `${Math.round(box.left)},${Math.round(box.top)} ${Math.round(box.width)} x ${Math.round(box.height)}`,
          ]
        : [];
    });
  });
}

for (const setup of SETUPS) {
  test(`REQ-ENG-09 REQ-SCR-02 REQ-TIER-05 REQ-CNT-01 on ${setup.name} the strips its tier draws show the particles going in and never a picture, every other strip its picture, tagged as a still, once the mark has formed, and the frame leaves and comes back the same way`, async ({
    page,
    isMobile,
  }) => {
    test.skip(setup.desktopOnly && isMobile, "A phone's own tier is tier 2");
    test.setTimeout(ENGINE_TIMEOUT_MS + 2 * FORM_TIMEOUT_MS + 60_000);
    await setup.force?.(page);
    const tier = await openHome(page);
    expect(setup.tiers).toContain(tier);
    const live = [...livePasses(tier)];
    const viewer = page.locator(VIEWER);

    await recordFrames(page);
    await scrollToPassStage(page);
    await expect(page.locator(FIELD)).toHaveAttribute(
      "data-chapter",
      "making-of",
      { timeout: FIELD_FOLLOW_MS },
    );
    expect(await liveStrips(page)).toEqual(live);
    await expectPicturesShown(page);
    if (live.length === 0) {
      // Tier 3 draws no pass, so the pictures stay and the frame says so.
      await page.waitForTimeout(STILL_PAGE_MS);
      expect(await viewer.getAttribute("data-drawn")).toBeNull();
      await expect(page.locator('[data-part="pass-stills-tag"]')).toHaveCSS(
        "opacity",
        "1",
      );
    } else {
      await waitForDrawn(page);
      for (const pass of PASSES) {
        const strip = page.locator(`${VIEWER} [data-pass-strip="${pass}"]`);
        const isLive = live.includes(pass);
        await expect(strip.locator(COVER), `the ${pass} cover`).toHaveCSS(
          "opacity",
          isLive ? "0" : "1",
        );
        const tag = strip.locator('[data-part="pass-still-tag"]');
        if (isLive) await expect(tag).toHaveCount(0);
        else await expect(tag).toBeVisible();
      }
      await expect(page.locator('[data-part="pass-stills-tag"]')).toHaveCount(
        0,
      );

      // Nothing of the veil lies over the live strips: the field's own is
      // off, and no plate reaches into the frame (story-veil.ts).
      await expect(page.locator(`${FIELD} [data-part="veil"]`)).toHaveCSS(
        "opacity",
        "0",
      );
      expect(await platesOverFrame(page)).toEqual([]);

      // Out of the screen's top, a step at a time, as a slow scroll goes.
      const height = await page.evaluate(() => innerHeight);
      for (let past = 0; past <= height; past += height / 12) {
        await scrollToPassStage(page, past);
        await page.waitForTimeout(40);
      }
      await expect(viewer).not.toHaveAttribute("data-drawn", /./);
      // And back: the mark forms again.
      await scrollToPassStage(page);
      await waitForDrawn(page);
    }
    const frames = await readFrames(page);
    expectStripsTrue(frames, live);
    if (live.length > 0) {
      // The frame was seen with the mark still on its way, no picture over
      // it. On the way out the mark is held a moment for a picture beside
      // it to go, and with no picture it is let go at once.
      const seen = new Set(frames.map(({ drawn }) => drawn));
      const hasPicture = live.length < PASSES.length;
      expect([...seen].sort()).toEqual(
        hasPicture ? ["in", "none", "out"] : ["in", "none"],
      );
    }
  });
}

// A link to the chapter puts its heading at the screen's top, and on a laptop
// the frame's foot is then under the screen's edge. The page is left where it
// lands: nothing here scrolls it on.
for (const { project, width, height } of [
  { project: "desktop", width: 1280, height: 720 },
  { project: "phone", width: 320, height: 568 },
] as const) {
  test(`REQ-ENG-09 REQ-SCR-01 at ${width} by ${height} the strips go live where a link to the chapter lands, with the frame's foot cut off`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== project, `The ${project} project`);
    test.setTimeout(ENGINE_TIMEOUT_MS + FORM_TIMEOUT_MS + 60_000);
    await page.setViewportSize({ width, height });
    await asTier2(page);
    await page.goto("/#making-of");
    await waitForField(page);
    const cut = await page
      .locator(PASS_STAGE)
      .evaluate(
        (stage) => stage.getBoundingClientRect().bottom - window.innerHeight,
      );
    expect(cut, "px of the frame under the screen's edge").toBeGreaterThan(
      TOLERANCE_PX,
    );
    await waitForDrawn(page);
    expect(await liveStrips(page)).toEqual([...livePasses(2)]);
  });
}

test("REQ-ENG-09 REQ-NAV-05 an egg typed over the live strips plays through them with no picture over any, and the mark forms again after it", async ({
  page,
}) => {
  test.setTimeout(ENGINE_TIMEOUT_MS + 3 * FORM_TIMEOUT_MS + 60_000);
  const tier = await openHome(page);
  test.skip(tier === 3, "Tier 3 has no live strip");
  const live = [...livePasses(tier)];
  await scrollToPassStage(page);
  await waitForDrawn(page);
  await recordFrames(page);
  await page.keyboard.type("gg");
  const viewer = page.locator(VIEWER);
  await expect(viewer).not.toHaveAttribute("data-drawn", /./);
  await expect.poll(() => liveStrips(page)).toEqual(live);
  // The egg plays 4.8 s of the field's own time, longer on a slow one, so
  // the mark is still away well into it.
  await page.waitForTimeout(3_000);
  await expect(viewer).not.toHaveAttribute("data-drawn", /./);
  for (const pass of PASSES) {
    await expect(
      page.locator(`${VIEWER} [data-pass-strip="${pass}"] ${COVER}`),
    ).toHaveCSS("opacity", "0");
  }
  await waitForDrawn(page);
  expectStripsTrue(await readFrames(page), live);
});

test("REQ-ENG-09 REQ-PERF-05 the pictures are not part of the first load, and on a slow connection each strip shows its ground and its name until its picture has been decoded", async ({
  page,
}) => {
  test.setTimeout(ENGINE_TIMEOUT_MS + 60_000);
  await asTier3(page);
  const asked: string[] = [];
  const paths = Object.values(PASS_STILLS) as string[];
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/still/pass-*.webp", async (route) => {
    asked.push(new URL(route.request().url()).pathname);
    await held;
    await route.continue();
  });
  await openHome(page);
  // The first load has long ended: the field has drawn and the story runs.
  await page.waitForLoadState("load");
  await page.waitForTimeout(STILL_PAGE_MS);
  expect(asked, "pictures asked for at the top of the page").toEqual([]);

  await recordFrames(page);
  await scrollToPassStage(page);
  await expect
    .poll(() => [...new Set(asked)].sort())
    .toEqual([...paths].sort());
  for (const pass of PASSES) {
    const strip = page.locator(`${VIEWER} [data-pass-strip="${pass}"]`);
    await expect(strip.locator(PICTURE)).toHaveAttribute(
      "data-state",
      "waiting",
    );
    await expect(strip.locator(COVER)).toHaveCSS("opacity", "1");
    await expect(
      strip.locator(COVER).getByText(passViewer.passes[pass].title),
    ).toBeVisible();
  }
  release();
  await expectPicturesShown(page);
  for (const image of await page.locator(`${VIEWER} ${PICTURE}`).all()) {
    await expect(image).toHaveCSS("opacity", "1");
  }
  expectStripsTrue(await readFrames(page), []);
});

test("REQ-ENG-09 REQ-TIER-03 a picture that cannot be fetched leaves its strip's ground and name, and the rest as they are", async ({
  page,
}) => {
  test.setTimeout(ENGINE_TIMEOUT_MS + 60_000);
  await asTier3(page);
  await page.route(`**${PASS_STILLS.glow}`, (route) => route.abort());
  await openHome(page);
  await scrollToPassStage(page);
  await expectPicturesShown(
    page,
    PASSES.filter((pass) => pass !== "glow"),
  );
  const strip = page.locator(`${VIEWER} [data-pass-strip="glow"]`);
  await expect(strip.locator(PICTURE)).toHaveCount(0);
  await expect(strip.locator(COVER)).toHaveCSS("opacity", "1");
  await expect(
    strip.locator(COVER).getByText(passViewer.passes.glow.title),
  ).toBeVisible();
});

/** Where each strip stands in the frame, in CSS pixels. */
function stripBoxes(page: Page) {
  return page.locator(PASS_STAGE).evaluate((stage) => {
    const frame = stage.getBoundingClientRect();
    return {
      frame: { width: frame.width, height: frame.height },
      isStill: stage.getAnimations({ subtree: true }).length === 0,
      strips: [...stage.querySelectorAll<HTMLElement>("[data-pass-strip]")].map(
        (strip) => {
          const box = strip.getBoundingClientRect();
          return {
            pass: strip.dataset.passStrip,
            start: box.left - frame.left,
            end: box.right - frame.left,
            width: box.width,
            height: box.height,
          };
        },
      ),
    };
  });
}

/** This pass, or none, is open: its strip, its words and no other's. */
async function expectOpen(page: Page, open: PassId | null) {
  for (const pass of PASSES) {
    const isOpen = pass === open;
    await expect(stripButton(page, pass)).toHaveAttribute(
      "aria-expanded",
      String(isOpen),
    );
    if (isOpen) await expect(wordsOf(page, pass)).toBeVisible();
    else await expect(wordsOf(page, pass)).toBeHidden();
  }
  if (open === null) await expect(page.locator(NAMES)).toBeVisible();
  else await expect(page.locator(NAMES)).toBeHidden();
  // The strips cover the frame, side by side in order, each wide enough for
  // a finger, the open one the widest.
  await expect
    .poll(
      async () => {
        const { frame, isStill, strips } = await stripBoxes(page);
        const joins = strips.every(
          (strip, index) =>
            Math.abs(strip.start - (strips[index - 1]?.end ?? 0)) <=
            TOLERANCE_PX,
        );
        const widest = [...strips].sort((a, b) => b.width - a.width)[0];
        return {
          // The strips have stopped, so the next press lands where it aims.
          isStill,
          joins,
          fills:
            Math.abs((strips.at(-1)?.end ?? 0) - frame.width) <= TOLERANCE_PX,
          fingers: strips.every(
            ({ width, height }) =>
              width >= TARGET_PX - 0.5 && height >= TARGET_PX,
          ),
          widest: open === null ? null : widest?.pass,
        };
      },
      { timeout: SETTLE_MS },
    )
    .toEqual({
      isStill: true,
      joins: true,
      fills: true,
      fingers: true,
      widest: open,
    });
}

test("REQ-ENG-09 REQ-A11Y-02 REQ-A11Y-05 every pass opens by its strip and by its name, with a press and from the keyboard, shows its own words, and closes again, focus never lost and the page never moved", async ({
  page,
  isMobile,
}) => {
  test.setTimeout(ENGINE_TIMEOUT_MS + 120_000);
  await asTier3(page);
  await openHome(page);
  const place = await scrollToPassStage(page);
  await expectOpen(page, null);
  const press = (target: Locator) => (isMobile ? target.tap() : target.click());

  // By each strip, one straight after another, then the same again to close.
  for (const pass of PASSES) {
    await press(stripButton(page, pass));
    await expectOpen(page, pass);
    await expect(wordsOf(page, pass)).toContainText(
      passViewer.passes[pass].body[0] ?? "",
    );
  }
  await press(stripButton(page, "final"));
  await expectOpen(page, null);
  expect(
    Math.abs((await page.evaluate(() => scrollY)) - place),
    "a press on a strip leaves the page where it is",
  ).toBeLessThanOrEqual(TOLERANCE_PX);

  // By each name, then back to that name.
  for (const pass of PASSES) {
    await press(nameButton(page, pass));
    await expectOpen(page, pass);
    await expect(wordsOf(page, pass).getByRole("heading")).toBeFocused();
    await press(
      wordsOf(page, pass).getByRole("button", { name: passViewer.back }),
    );
    await expectOpen(page, null);
    await expect(nameButton(page, pass)).toBeFocused();
  }

  // From the keyboard: Tab goes through the five strips in order, Enter and
  // Space open and close, and the strip keeps the focus.
  await stripButton(page, PASSES[0]).focus();
  for (const [index, pass] of PASSES.entries()) {
    if (index > 0) await page.keyboard.press("Tab");
    await expect(stripButton(page, pass)).toBeFocused();
    await page.keyboard.press("Enter");
    await expectOpen(page, pass);
    await expect(stripButton(page, pass)).toBeFocused();
    const focus = await focusedView(page);
    expect(focus.top).toBeGreaterThanOrEqual(0);
    expect(focus.bottom).toBeLessThanOrEqual(focus.viewHeight);
    await page.keyboard.press("Space");
    await expectOpen(page, null);
  }
  // Then the names, and Enter on one takes the focus to its words.
  await page.keyboard.press("Tab");
  await expect(nameButton(page, PASSES[0])).toBeFocused();
  await page.keyboard.press("Enter");
  await expectOpen(page, PASSES[0]);
  await expect(wordsOf(page, PASSES[0]).getByRole("heading")).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(nameButton(page, PASSES[0])).toBeFocused();
});

test("REQ-ENG-09 REQ-A11Y-01 REQ-A11Y-05 each strip is one named button that says what it shows and which words it opens, and the section has no accessibility violation with none open or one", async ({
  page,
}) => {
  test.setTimeout(ENGINE_TIMEOUT_MS + 90_000);
  await asTier3(page);
  await openHome(page);
  await scrollToPassStage(page);
  await expectPicturesShown(page);
  // The strips stand on their frame, so the list's own box has no height.
  await expect(
    page.getByRole("list", { name: passViewer.group, exact: true }),
  ).toHaveCount(1);
  for (const pass of PASSES) {
    const button = stripButton(page, pass);
    await expect(button).toHaveCount(1);
    await expect(button).toHaveAccessibleDescription(
      passViewer.passes[pass].shows,
    );
    const words = await button.getAttribute("aria-controls");
    expect(words).toBe(await wordsOf(page, pass).getAttribute("id"));
  }
  // The title and the intro have come in, so a scan reads them at full.
  await expect(page.locator("#making-of-heading")).toBeVisible();
  await page.waitForTimeout(STILL_PAGE_MS);
  await expectNoAxeViolations(page);
  await stripButton(page, "density").click();
  await expectOpen(page, "density");
  await page.waitForTimeout(600);
  await expectNoAxeViolations(page);
});

test("REQ-ENG-09 REQ-SCR-07 a strip opens over a live field with every strip showing what it says in every frame, and the passes stay live through it", async ({
  page,
}) => {
  test.setTimeout(ENGINE_TIMEOUT_MS + FORM_TIMEOUT_MS + 60_000);
  await asTier2(page);
  await openHome(page);
  await scrollToPassStage(page);
  await waitForDrawn(page);
  await recordFrames(page);
  for (const pass of ["density", "velocity", "points"] as const) {
    await stripButton(page, pass).click();
    await expectOpen(page, pass);
  }
  await stripButton(page, "points").click();
  await expectOpen(page, null);
  await page.waitForTimeout(700);
  const frames = await readFrames(page);
  expectStripsTrue(frames, [...LIVE_PASSES[2]]);
  expect([...new Set(frames.map(({ drawn }) => drawn))]).toEqual(["in"]);
  // The picture of the pass that is not live kept its place in the frame.
  await expect
    .poll(() =>
      page.locator(PASS_STAGE).evaluate((stage, selector) => {
        const frame = stage.getBoundingClientRect();
        return [...stage.querySelectorAll(selector)].map((image) => {
          const box = image.getBoundingClientRect();
          return (
            Math.abs(box.left - frame.left) <= 1 &&
            Math.abs(box.width - frame.width) <= 1
          );
        });
      }, PICTURE),
    )
    .toEqual(PASSES.map(() => true));
});

/** One way to move a page, and how far it took it from this place. */
type Move = {
  name: string;
  /** Down the page, so it needs room below where it starts. */
  isDown: boolean;
  run: (page: Page) => Promise<void>;
};

async function movedBy(page: Page, move: Move): Promise<number> {
  await scrollAtRest(page, { quietMs: 400, timeoutMs: 5_000 });
  const from = await page.evaluate(() => scrollY);
  await move.run(page);
  const places = await scrollAtRest(page, {
    from,
    quietMs: 600,
    timeoutMs: 10_000,
  });
  return Math.round((places.at(-1) ?? from) - from);
}

/** A finger down the middle of the screen, moved in small steps, then still. */
function swipe(up: number): Move["run"] {
  return async (page) => {
    const cdp = await page.context().newCDPSession(page);
    const view = page.viewportSize() ?? { width: 375, height: 812 };
    const x = Math.round(view.width / 2);
    const y = Math.round(view.height / 2);
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x, y }],
    });
    for (let step = 1; step <= 10; step += 1) {
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x, y: y - (step * up) / 10 }],
      });
      await page.waitForTimeout(20);
    }
    // The finger stops before it lifts, so no momentum carries the page on.
    await page.waitForTimeout(250);
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await cdp.detach();
  };
}

test("REQ-SCR-02 REQ-SCR-03 a turn of the wheel, a swipe and every scroll key move the page as far over the frame as they do on /about, both ways, and it stays where they leave it", async ({
  page,
  isMobile,
}, testInfo) => {
  test.setTimeout(ENGINE_TIMEOUT_MS + 150_000);
  await asTier2(page);
  const key = (name: string): Move => ({
    name,
    isDown: !name.endsWith("Up"),
    run: (target) => target.keyboard.press(name),
  });
  const moves: Move[] = isMobile
    ? [
        { name: "a swipe up", isDown: true, run: swipe(180) },
        { name: "a swipe down", isDown: false, run: swipe(-180) },
        key("PageDown"),
        key("PageUp"),
      ]
    : [
        ...[120, -120, 360, -360].map((delta) => ({
          name: `a wheel turn of ${delta}`,
          isDown: delta > 0,
          run: (target: Page) => target.mouse.wheel(0, delta),
        })),
        ...["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Space"].map(key),
      ];
  const view = page.viewportSize() ?? { width: 1280, height: 800 };

  // The same place each time: the frame's middle in the middle of the screen,
  // and on /about, a shorter page, a place with room the way the move goes.
  const measure = async (place: (isDown: boolean) => Promise<unknown>) => {
    const read: Record<string, number> = {};
    for (const move of moves) {
      await place(move.isDown);
      await page.evaluate(() =>
        (document.activeElement as HTMLElement | null)?.blur(),
      );
      await page.mouse.move(view.width / 2, view.height / 2);
      read[move.name] = await movedBy(page, move);
    }
    return read;
  };

  await openHome(page);
  if (!isMobile) {
    await expect(page.locator("html")).toHaveClass(LENIS_CLASS, {
      timeout: STORY_TIMEOUT_MS,
    });
  }
  await scrollToPassStage(page);
  await waitForDrawn(page);
  const here = await measure(() => scrollToPassStage(page));
  // Nothing brings it back or on: the page stays where the last one left it.
  expect(await scrollPositionsFor(page, STILL_PAGE_MS)).toHaveLength(1);

  await page.goto("/about");
  await waitForHydration(page);
  if (!isMobile) {
    await expect(page.locator("html")).toHaveClass(LENIS_CLASS, {
      timeout: STORY_TIMEOUT_MS,
    });
  }
  const there = await measure((isDown) =>
    page.evaluate((down) => {
      const end = document.documentElement.scrollHeight - innerHeight;
      scrollTo({ top: down ? 60 : end - 60, behavior: "instant" });
    }, isDown),
  );
  const line = `the frame ${JSON.stringify(here)}; /about ${JSON.stringify(there)}`;
  testInfo.annotations.push({ type: "scroll", description: line });
  for (const { name } of moves) {
    expect(there[name], `${name} moves /about. ${line}`).not.toBe(0);
    expect(
      Math.abs((here[name] ?? 0) - (there[name] ?? 0)),
      `${name}. ${line}`,
    ).toBeLessThanOrEqual(TOLERANCE_PX);
  }
});

test("REQ-SCR-02 nothing in the section stops a wheel, a finger or a key, whether a strip is open or not", async ({
  page,
}) => {
  test.setTimeout(ENGINE_TIMEOUT_MS + 60_000);
  await asTier3(page);
  // Every listener for these four kinds put on anything inside the section.
  await page.addInitScript(() => {
    const kept: { target: EventTarget; type: string }[] = [];
    const add = EventTarget.prototype.addEventListener;
    EventTarget.prototype.addEventListener = function (
      this: EventTarget,
      type: string,
      ...rest: [EventListenerOrEventListenerObject | null, unknown?]
    ) {
      if (
        /^(wheel|mousewheel|touchstart|touchmove|touchend|keydown)$/.test(type)
      ) {
        kept.push({ target: this, type });
      }
      Reflect.apply(add, this, [type, ...rest]);
    };
    Object.assign(window, { passListeners: kept });
  });
  await openHome(page);
  await scrollToPassStage(page);
  const readStopped = () =>
    page.locator(VIEWER).evaluate((viewer) => {
      const { passListeners } = window as unknown as {
        passListeners: { target: EventTarget; type: string }[];
      };
      const inside = passListeners
        .filter(
          ({ target }) => target instanceof Node && viewer.contains(target),
        )
        .map(({ type }) => type);
      // Sent at a strip and at the words, as a finger and a key send them.
      // The wheel is Lenis's on a desktop: it scrolls the page itself.
      const stopped = [
        ...viewer.querySelectorAll("[data-pass-strip] button, h3, p"),
      ].flatMap((element) =>
        ["touchstart", "touchmove", "touchend"]
          .map((type) => new Event(type, { bubbles: true, cancelable: true }))
          .concat(
            ["ArrowDown", "ArrowUp", "ArrowRight", "PageDown", "End"].map(
              (key) =>
                new KeyboardEvent("keydown", {
                  key,
                  bubbles: true,
                  cancelable: true,
                }),
            ),
          )
          .filter((event) => !element.dispatchEvent(event))
          .map((event) => `${event.type} on ${element.tagName}`),
      );
      return { inside, stopped };
    });
  expect(await readStopped()).toEqual({ inside: [], stopped: [] });
  await stripButton(page, "glow").click();
  await expectOpen(page, "glow");
  expect(await readStopped()).toEqual({ inside: [], stopped: [] });
  // A finger on the frame may pan and zoom the page.
  const actions = await page
    .locator(`${PASS_STAGE}, ${PASS_STAGE} *`)
    .evaluateAll((elements) => [
      ...new Set(
        elements.map((element) => getComputedStyle(element).touchAction),
      ),
    ]);
  expect(
    actions.filter((it) => !["auto", "manipulation"].includes(it)),
  ).toEqual([]);
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("REQ-CNT-01 REQ-ENG-09 the static HTML holds the five strips with their pictures and the words of every pass, with no control that does nothing", async ({
    page,
  }) => {
    await page.goto("/");
    const viewer = page.locator(VIEWER);
    await expect(viewer).toBeVisible();
    await expect(viewer.getByRole("button")).toHaveCount(0);
    await expect(viewer.locator(PICTURE)).toHaveCount(PASSES.length);
    for (const pass of PASSES) {
      const copy = passViewer.passes[pass];
      const words = wordsOf(page, pass);
      await expect(words).toBeVisible();
      await expect(
        words.getByRole("heading", { name: copy.title }),
      ).toBeVisible();
      for (const text of copy.body) await expect(words).toContainText(text);
      await expect(viewer.locator(`[data-pass-strip="${pass}"]`)).toContainText(
        copy.shows,
      );
      await viewer
        .locator(`[data-pass-strip="${pass}"] ${PICTURE}`)
        .scrollIntoViewIfNeeded();
      await expect(
        viewer.locator(`[data-pass-strip="${pass}"] ${PICTURE}`),
      ).toHaveCSS("opacity", "1");
    }
    await expect(page.locator('[data-part="pass-stills-tag"]')).toBeVisible();
    await expect(viewer.locator("[data-live]")).toHaveCount(0);
  });
});

test("REQ-ENG-09 REQ-A11Y-04 calm mode turned on over the live strips puts every picture back at once, and off again they go and the mark forms anew", async ({
  page,
}) => {
  test.setTimeout(ENGINE_TIMEOUT_MS + 2 * FORM_TIMEOUT_MS + 60_000);
  await asTier2(page);
  await openHome(page);
  await scrollToPassStage(page);
  await waitForDrawn(page);
  await recordFrames(page);
  // The switch itself is far from the frame, so it is pressed where it is.
  const pressCalm = () =>
    page
      .getByRole("switch", { name: "Calm mode", exact: true })
      .first()
      .evaluate((control) => (control as HTMLElement).click());
  await pressCalm();
  await expect(page.locator(`${VIEWER} [data-live]`)).toHaveCount(0);
  await expect(page.locator(VIEWER)).not.toHaveAttribute("data-drawn", /./);
  await expect(page.locator('[data-part="pass-stills-tag"]')).toHaveCSS(
    "opacity",
    "1",
  );
  // Calm opens a strip with no transition.
  await stripButton(page, "glow").evaluate((it) => (it as HTMLElement).click());
  const { strips } = await stripBoxes(page);
  expect(
    strips.find(({ pass }) => pass === "glow")?.width ?? 0,
    "the strip is open at once",
  ).toBeGreaterThan(
    Math.max(
      ...strips.filter(({ pass }) => pass !== "glow").map(({ width }) => width),
    ),
  );
  await expect(page.locator(`${VIEWER} [data-pass-strip="glow"]`)).toHaveCSS(
    "transition-property",
    "none",
  );
  await pressCalm();
  await waitForDrawn(page);
  expectStripsTrue(await readFrames(page), [...LIVE_PASSES[2]]);
});

test("REQ-ENG-09 REQ-TIER-04 the field changed to tier 3 over the live strips puts every picture back at once", async ({
  page,
}) => {
  test.setTimeout(2 * ENGINE_TIMEOUT_MS + FORM_TIMEOUT_MS + 60_000);
  await asTier2(page);
  await openHome(page);
  await scrollToPassStage(page);
  await waitForDrawn(page);
  await recordFrames(page);
  await waitForHydration(page);
  await page.keyboard.press("Control+K");
  await expect(paletteDialog(page)).toBeVisible({ timeout: DIALOG_CODE_MS });
  await paletteInput(page).fill("quality");
  const tierRow = paletteRow(page, paletteCopy.settings.tier);
  await expect(tierRow).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(paletteInput(page)).toHaveAttribute(
    "placeholder",
    paletteCopy.tierPage.placeholder,
  );
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await expect(page.locator(FIELD)).toHaveAttribute("data-tier", "3", {
    timeout: ENGINE_TIMEOUT_MS,
  });
  await expect(page.locator(`${VIEWER} [data-live]`)).toHaveCount(0);
  await expect(page.locator(VIEWER)).not.toHaveAttribute("data-drawn", /./);
  await expectPicturesShown(page);
  expectStripsTrue(await readFrames(page), [...LIVE_PASSES[2]]);
});

test("REQ-ENG-09 REQ-ENG-08 REQ-TIER-05 a graphics context lost over the live strips puts every picture back", async ({
  page,
}) => {
  test.setTimeout(2 * ENGINE_TIMEOUT_MS + FORM_TIMEOUT_MS + 60_000);
  await asTier2(page);
  await openHome(page);
  await scrollToPassStage(page);
  await waitForDrawn(page);
  await recordFrames(page);
  const isLost = await page
    .locator(`${FIELD} [data-part="host"] > canvas`)
    .evaluate((canvas) => {
      const context = (canvas as HTMLCanvasElement).getContext("webgl2");
      const extension = context?.getExtension("WEBGL_lose_context");
      extension?.loseContext();
      return extension !== null && extension !== undefined;
    });
  expect(isLost, "the browser offers WEBGL_lose_context").toBe(true);
  await expect(page.locator(FIELD)).toHaveAttribute("data-tier", "3", {
    timeout: ENGINE_TIMEOUT_MS,
  });
  await expect(page.locator(`${VIEWER} [data-live]`)).toHaveCount(0);
  await expect(page.locator(VIEWER)).not.toHaveAttribute("data-drawn", /./);
  await expectPicturesShown(page);
  expectStripsTrue(await readFrames(page), [...LIVE_PASSES[2]]);
});

for (const [name, prepare] of [
  [
    "under reduced motion",
    (page: Page) => page.emulateMedia({ reducedMotion: "reduce" }),
  ],
  ["with calm mode on from the start", withCalmKey],
] as const) {
  test(`REQ-ENG-09 REQ-A11Y-03 REQ-A11Y-04 ${name} the strips are pictures, tagged so, nothing is live, and a strip still opens and closes, with no movement`, async ({
    page,
  }) => {
    test.setTimeout(ENGINE_TIMEOUT_MS + 60_000);
    await prepare(page);
    await page.goto("/");
    expect(await waitForStory(page), "the story runs calm").toBe("fade");
    await expect(calmToggle(page)).toHaveAttribute("aria-checked", "true");
    await scrollToPassStage(page);
    await expectPicturesShown(page);
    await page.waitForTimeout(STILL_PAGE_MS);
    await expect(page.locator(`${VIEWER} [data-live]`)).toHaveCount(0);
    await expect(page.locator(VIEWER)).not.toHaveAttribute("data-drawn", /./);
    await expect(page.locator('[data-part="pass-stills-tag"]')).toHaveCSS(
      "opacity",
      "1",
    );
    for (const part of [
      `${VIEWER} [data-pass-strip]`,
      `${VIEWER} ${PICTURE}`,
    ]) {
      await expect(page.locator(part).first()).toHaveCSS(
        "transition-property",
        "none",
      );
    }
    await stripButton(page, "velocity").click();
    await expectOpen(page, "velocity");
    await stripButton(page, "velocity").click();
    await expectOpen(page, null);
  });
}

/** Text spacing a visitor may set, which must cut nothing off (WCAG 1.4.12). */
const TEXT_SPACING = `
  * { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; }
  p { margin-block-end: 2em !important; }
`;

/**
 * Every part of the viewer that lies past the page's edges or, of the
 * strips' own tags and the panel's words, past the box that holds it.
 */
function cutParts(page: Page): Promise<string[]> {
  return page.locator(VIEWER).evaluate((viewer) => {
    const width = document.documentElement.clientWidth;
    const past: string[] = [];
    const name = (element: Element) =>
      `${element.tagName.toLowerCase()} "${(element.textContent ?? "").trim().slice(0, 30)}"`;
    for (const element of viewer.querySelectorAll<HTMLElement>(
      "[data-pass-stage], button, h3, p",
    )) {
      if (!element.checkVisibility({ visibilityProperty: true })) continue;
      const box = element.getBoundingClientRect();
      if (box.left < -1 || box.right > width + 1) past.push(name(element));
      if (element.scrollWidth > element.clientWidth + 1)
        past.push(name(element));
    }
    return past;
  });
}

for (const { project, width, height } of [
  { project: "desktop", width: 1024, height: 768 },
  { project: "desktop", width: 1280, height: 600 },
  { project: "desktop", width: 1366, height: 640 },
  { project: "desktop", width: 1920, height: 1080 },
  { project: "desktop", width: 2560, height: 1440 },
  { project: "phone", width: 320, height: 568 },
  { project: "phone", width: 390, height: 664 },
  { project: "phone", width: 667, height: 375 },
  { project: "phone", width: 834, height: 1112 },
  { project: "phone", width: 1112, height: 834 },
] as const) {
  test(`REQ-ENG-09 REQ-A11Y-01 REQ-A11Y-05 at ${width} by ${height} the frame can stand whole on the screen under the bar, its strips a finger wide, open or not, with nothing cut off`, async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== project, `The ${project} project`);
    test.setTimeout(ENGINE_TIMEOUT_MS + 60_000);
    await page.setViewportSize({ width, height });
    await asTier3(page);
    await openHome(page);
    await scrollToPassStage(page);
    const room = await page.locator(PASS_STAGE).evaluate((stage) => {
      const bar = document.querySelector('[data-part="site-bar"]');
      return {
        frame: stage.getBoundingClientRect().height,
        screen: innerHeight,
        bar: bar?.getBoundingClientRect().height ?? 0,
      };
    });
    const line = JSON.stringify(room);
    // A phone on its side has less height than the frame's least size: the
    // page still shows it, and its strips draw the flow on a tier that draws.
    if (height >= 500) {
      expect(room.frame, line).toBeLessThanOrEqual(room.screen - room.bar);
    }
    // Where a link to the chapter lands, enough of the frame is in view for
    // the field to form the mark.
    if (height >= 500) {
      const landed = await page.evaluate((selector) => {
        document
          .querySelector("#making-of")
          ?.scrollIntoView({ behavior: "instant" });
        const box = document.querySelector(selector)!.getBoundingClientRect();
        const shown = Math.min(box.bottom, innerHeight) - Math.max(box.top, 0);
        return shown / box.height;
      }, PASS_STAGE);
      expect(landed, "the frame's share on the screen").toBeGreaterThan(
        FRAME_SHARE,
      );
      await scrollToPassStage(page);
    }
    await expectOpen(page, null);
    expect(await pageOverflow(page)).toBe(0);
    expect(await cutParts(page)).toEqual([]);
    for (const pass of ["points", "final"] as const) {
      await stripButton(page, pass).click();
      await expectOpen(page, pass);
      expect(await cutParts(page)).toEqual([]);
    }
    expect(await pageOverflow(page)).toBe(0);
  });
}

test("REQ-A11Y-01 with a visitor's own text spacing the viewer cuts none of its words off, open or not", async ({
  page,
}) => {
  test.setTimeout(ENGINE_TIMEOUT_MS + 60_000);
  await asTier3(page);
  await openHome(page);
  await page.addStyleTag({ content: TEXT_SPACING });
  await scrollToPassStage(page);
  await expectOpen(page, null);
  expect(await cutParts(page)).toEqual([]);
  for (const pass of PASSES) {
    await nameButton(page, pass).evaluate((it) => (it as HTMLElement).click());
    await expectOpen(page, pass);
    expect(await cutParts(page)).toEqual([]);
    await wordsOf(page, pass)
      .getByRole("button", { name: passViewer.back })
      .click();
  }
});

test("REQ-ENG-09 the chapter's heading and intro come first, then the frame and the words, then the way to the full study", async ({
  page,
}) => {
  await asTier3(page);
  await openHome(page);
  const { makingOf } = pages.home;
  const making = page.locator('main section[data-chapter="making-of"]');
  await expect(making.getByRole("heading", { level: 2 })).toHaveAccessibleName(
    makingOf.title,
  );
  await expect(making).toContainText(makingOf.intro);
  const link = making.getByRole("link", { name: makingOf.link.label });
  await expect(link).toHaveAttribute("href", makingOf.link.href);
  const order = await making.evaluate((section) =>
    [
      "h2",
      "[data-story-intro]",
      "[data-pass-stage]",
      "[data-pass-words]",
      "a",
    ].map(
      (selector) =>
        (section.querySelector(selector)?.getBoundingClientRect().top ?? 0) +
        scrollY,
    ),
  );
  expect(order).toEqual([...order].sort((a, b) => a - b));
});
