import { devices, expect, test, type Page } from "@playwright/test";

import { CARRY_REFORM_MS } from "../../src/engine/story";
import {
  BLOOM_AT,
  BLOOM_MARK_AT,
  calmProgress,
} from "../../src/engine/runtime/story";
import { colors } from "../../src/tokens/colors";
import { pixelStats, type Box } from "../gpu/pixels";
import { withoutLoader } from "../support/loader";
import { setFieldVeil } from "../support/tiers";
import { quietServices } from "../support/quiet";

// PostHog answered here, the check a stand-in, the analytics card answered.
test.beforeEach(async ({ context }) => {
  await quietServices(context);
});

// Text over the field keeps 4.5 to 1 against the brightest pixel behind it
// (REQ-A11Y-06). Measured on the production build, headed, from screenshots
// of the field with the page's text hidden, so only the field and its veil
// are sampled inside the boxes the text occupies.

const FIELD = '[data-testid="engine-field"]';
const MINIMUM = 4.5;
// The page's text is hidden while the field is measured. The plates that
// text held on screen brings along (home/held-plate.tsx) and the hero
// eyebrow's dense plate (site/label.tsx) are part of the veil, as the
// veil's own plates are, so they stay. So does the field chapter's tier 3
// wordmark still (home/field-still.tsx), which is the field there.
// The scroll rail hangs from body, outside all three, and its light is not
// the field's.
const HIDE_TEXT =
  "header, main, footer, [data-part='scroll-rail'] { visibility: hidden !important; } " +
  "main :is([data-part='own-plate'], [data-part='dense-plate'], [data-part='field-still']) { visibility: visible !important; }";
const FRAMES = Number(process.env.CONTRAST_FRAMES ?? 12);
// From the top of the page, the field leaves its starting haze and gathers
// into the hero's dot in under this.
const HERO_SETTLE_MS = 3_000;
const FRAME_GAP_MS = 250;
// Extra veil strengths to measure beside the shipped one, as "0.5,0.7".
const EXTRA_VEILS = (process.env.CONTRAST_VEILS ?? "")
  .split(",")
  .filter((value) => value !== "")
  .map(Number);

function luminance(hex: string): number {
  const channel = (offset: number) => {
    const value = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

function contrast(textHex: string, backgroundLuminance: number): number {
  return (luminance(textHex) + 0.05) / (backgroundLuminance + 0.05);
}

type NamedBox = Box & { name: string };

/** The boxes of the bar's and the hero's text that sit straight on the field. */
async function textBoxes(
  page: Page,
): Promise<{ boxes: NamedBox[]; own: number }> {
  return page.evaluate(() => {
    const boxes: NamedBox[] = [];
    let own = 0;
    const elements = document.querySelectorAll(
      'header :is(a, button), section[data-chapter="hero"] :is(p, h1, a, button)',
    );
    for (const element of elements) {
      const box = element.getBoundingClientRect();
      const inView =
        box.width > 0 &&
        box.height > 0 &&
        box.bottom > 0 &&
        box.top < window.innerHeight;
      if (!inView) continue;
      // A filled button carries its own background; the field is not behind
      // its text.
      const fill = getComputedStyle(element).backgroundColor;
      if (fill !== "rgba(0, 0, 0, 0)" && fill !== "transparent") {
        own += 1;
        continue;
      }
      boxes.push({
        x: box.x,
        y: box.y,
        width: box.width,
        height: box.height,
        name: `${element.tagName.toLowerCase()} "${(element.textContent ?? "").trim().slice(0, 24)}"`,
      });
    }
    return { boxes, own };
  });
}

const CASES = [
  {
    name: "tier 1 at 1280 x 800",
    viewport: { width: 1280, height: 800 },
    tier: 1,
    setup: "none",
  },
  {
    name: "tier 1 at 375 x 812",
    viewport: { width: 375, height: 812 },
    tier: 1,
    setup: "none",
  },
  {
    name: "tier 2 at 1280 x 800",
    viewport: { width: 1280, height: 800 },
    tier: 2,
    setup: "no-webgpu",
  },
  {
    name: "tier 2 on a touch screen at 375 x 812",
    viewport: { width: 375, height: 812 },
    tier: 2,
    setup: "touch",
  },
  {
    name: "tier 3 still at 1280 x 800",
    viewport: { width: 1280, height: 800 },
    tier: 3,
    setup: "save-data",
  },
  {
    name: "tier 3 still at 375 x 812",
    viewport: { width: 375, height: 812 },
    tier: 3,
    setup: "save-data",
  },
] as const;

for (const { name, viewport, tier, setup } of CASES) {
  test(`REQ-A11Y-06 text over the field keeps 4.5 to 1: ${name}`, async ({
    browser,
    baseURL,
  }) => {
    // A touch screen is emulated at a pixel ratio of 1, so the screenshot's
    // pixels are the page's own.
    const context = await browser.newContext({
      baseURL,
      ...(setup === "touch"
        ? { ...devices["Pixel 5"], deviceScaleFactor: 1 }
        : {}),
      viewport,
    });
    // This test's own context gets the stand-ins too.
    await quietServices(context);
    const page = await context.newPage();
    await withoutLoader(page);
    try {
      if (setup === "no-webgpu") {
        await page.addInitScript(() => {
          Reflect.deleteProperty(Navigator.prototype, "gpu");
        });
      }
      if (setup === "save-data") {
        await page.addInitScript(() => {
          Object.defineProperty(navigator, "connection", {
            value: { saveData: true },
            configurable: true,
          });
        });
      }

      await page.goto("/");
      const field = page.locator(FIELD);
      await expect(field).toHaveAttribute("data-ready", "true", {
        timeout: 90_000,
      });
      const reason = await field.getAttribute("data-tier-reason");
      test.skip(
        (await field.getAttribute("data-tier")) !== String(tier),
        `This machine gave tier ${await field.getAttribute("data-tier")} (${reason}), not tier ${tier}`,
      );
      await expect(field).toHaveCSS("opacity", "1");
      // The window is on a real screen, where a stray wheel or key can
      // scroll it; the hero must be the part that is measured, so the page
      // goes to the top and the field to the hero's state before anything
      // is sampled.
      await page.evaluate(() =>
        window.scrollTo({ top: 0, behavior: "instant" }),
      );
      await expect(field).toHaveAttribute("data-chapter", "hero");
      if (tier === 3) {
        await expect(field.locator('img[data-part="still"]')).toHaveCSS(
          "opacity",
          "1",
        );
      } else {
        // The field needs a moment to leave its even starting haze, and to
        // gather into the hero's dot after any scroll.
        await page.waitForTimeout(HERO_SETTLE_MS);
      }
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
      const { boxes, own } = await textBoxes(page);
      expect(
        boxes.length,
        `text boxes in view at scroll ${await page.evaluate(() => window.scrollY)}`,
      ).toBeGreaterThan(5);
      await page.addStyleTag({ content: HIDE_TEXT });

      const shipped = Number(
        await field.evaluate((element) =>
          getComputedStyle(element).getPropertyValue("--field-veil"),
        ),
      );
      expect(Number.isFinite(shipped)).toBe(true);

      const worst = new Map<number, { text: number; muted: number }>();
      // 0 is the bare field and 1 the bare background, which shows whether
      // the screenshot returns the page's own colours.
      const veils = new Set([0, ...EXTRA_VEILS, shipped, 1]);
      test.setTimeout(60_000 + veils.size * FRAMES * 2_000);
      for (const veil of veils) {
        await setFieldVeil(page, veil);
        // The veil's plates behind the text (story-veil.ts) and the plates the
        // held words bring (held-plate.tsx) are part of the shipped veil, so
        // they stay for every measured strength. The control looks at the bare
        // background alone: void plates blended over void come back a level or
        // two brighter (#09090B), and the field chapter's held plates start at
        // the fold, so their soft edge reaches up into the hero's last row.
        // HIDE_TEXT shows the held plates with an important rule, which only an
        // important inline rule outranks.
        await page.evaluate((isControl) => {
          for (const plate of document.querySelectorAll<HTMLElement>(
            '[data-part="veil-plates"], main [data-part="own-plate"]',
          )) {
            if (isControl) {
              plate.style.setProperty("visibility", "hidden", "important");
            } else {
              plate.style.removeProperty("visibility");
            }
          }
        }, veil === 1);
        let maxLuminance = 0;
        let brightest = "";
        let where = "nowhere";
        // A still picture and the bare background do not change.
        const frames = tier === 3 || veil === 1 ? 1 : FRAMES;
        for (let frame = 0; frame < frames; frame += 1) {
          await page.waitForTimeout(FRAME_GAP_MS);
          const stats = await pixelStats(page, await page.screenshot(), boxes);
          if (stats.maxLuminance >= maxLuminance) {
            maxLuminance = stats.maxLuminance;
            brightest = stats.brightest;
            const at = stats.brightestAt;
            const box = at === null ? undefined : boxes[at.box];
            where =
              at === null || box === undefined
                ? "nowhere"
                : `(${at.x}, ${at.y}) in ${box.name} at (${Math.round(box.x)}, ${Math.round(box.y)}) ${Math.round(box.width)} x ${Math.round(box.height)}, frame ${frame + 1}`;
          }
        }
        const result = {
          text: contrast(colors.text, maxLuminance),
          muted: contrast(colors.muted, maxLuminance),
        };
        worst.set(veil, result);
        console.log(
          `contrast ${name} (${reason}) veil ${veil}${veil === shipped ? " shipped" : ""}: ` +
            `brightest ${brightest} at ${where}, luminance ${maxLuminance.toFixed(4)} in ` +
            `${boxes.length} text boxes over ${frames} frames; text ${colors.text} ` +
            `${result.text.toFixed(2)} to 1, muted ${colors.muted} ${result.muted.toFixed(2)} to 1` +
            (own > 0 ? `; ${own} filled elements left out` : ""),
        );
        // The control: a screenshot with shifted colours would skew every
        // ratio above, so the bare background must come back as its token.
        if (veil === 1) {
          expect(
            brightest,
            "the screenshot returns the page's own colours",
          ).toBe(colors.void.toUpperCase());
        }
      }

      expect(worst.get(shipped)?.text).toBeGreaterThanOrEqual(MINIMUM);
      expect(worst.get(shipped)?.muted).toBeGreaterThanOrEqual(MINIMUM);
    } finally {
      await context.close();
    }
  });
}

// Further down the page the field gathers into formations: the mark then
// the wordmark in the field chapter, a shape per study inside its frame, the
// mark in the making-of's frame, the strands and the sky. They
// pack the particles far more densely than the ambient field, so the text in
// view at each one is measured too (REQ-A11Y-06).

type ColouredBox = Box & { colour: string };

/**
 * Every piece of text in view that sits straight on the field, with the
 * colour it is drawn in. Text on a card or a chip has its own surface, so the
 * field is not behind it; visually hidden scene lines, hidden or invisible
 * elements and text faded to nothing are not drawn at all. Text hidden from
 * assistive technology is still drawn and still read by the eye, so it is
 * measured.
 */
async function textOnField(
  page: Page,
): Promise<{ boxes: ColouredBox[]; own: number }> {
  return page.evaluate(() => {
    const boxes: ColouredBox[] = [];
    let own = 0;
    const hex = (rgb: string) => {
      const parts = rgb.match(/\d+(\.\d+)?/g)?.slice(0, 3) ?? ["0", "0", "0"];
      return `#${parts
        .map((part) => Number(part).toString(16).padStart(2, "0"))
        .join("")}`.toUpperCase();
    };
    const filled = (element: Element) => {
      for (
        let node: Element | null = element;
        node !== null && node !== document.body;
        node = node.parentElement
      ) {
        const fill = getComputedStyle(node).backgroundColor;
        if (fill !== "rgba(0, 0, 0, 0)" && fill !== "transparent") return true;
      }
      return false;
    };
    /** What holds each run of text in the element that is drawn at all. */
    const shownRuns = (element: Element) => {
      const holders: Element[] = [];
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (let run = walker.nextNode(); run !== null; run = walker.nextNode()) {
        const holder = run.parentElement;
        if (holder === null || (run.textContent ?? "").trim() === "") continue;
        if (holder.closest(".sr-only, [hidden]") !== null) continue;
        const { visibility } = getComputedStyle(holder);
        if (visibility === "hidden") continue;
        let shown = 1;
        for (
          let node: Element | null = holder;
          node !== null && node !== document.body;
          node = node.parentElement
        ) {
          const style = getComputedStyle(node);
          shown *= style.display === "none" ? 0 : Number(style.opacity);
        }
        if (shown > 0) holders.push(holder);
      }
      return holders;
    };
    const elements = document.querySelectorAll(
      "header :is(a, button), main :is(h1, h2, h3, p, a, li, dt, dd, span)",
    );
    for (const element of elements) {
      if (element.closest(".sr-only, [hidden]")) continue;
      if (getComputedStyle(element).visibility === "hidden") continue;
      // A study row holds its frame, where the field forms the study's
      // shape on purpose; its words are measured by their own elements.
      if (element.querySelector('[data-stage="frame"]') !== null) continue;
      // A strip of the making-of holds its face, where the field draws its
      // pass on purpose; its number and its tag stand on grounds of their
      // own, and the words on the panel beside the frame.
      if (element.querySelector("[data-pass-face]") !== null) continue;
      const box = element.getBoundingClientRect();
      const inView =
        box.width > 2 &&
        box.height > 2 &&
        box.bottom > 0 &&
        box.top < window.innerHeight;
      if (!inView || (element.textContent ?? "").trim() === "") continue;
      // Its runs of text say what it is: a run faded out is not drawn (a
      // strip's name under the cover that gave way to its live pass), and one
      // with a ground of its own is not on the field, even in a holder with
      // none. One run straight on the field, and the whole box is measured.
      const runs = shownRuns(element);
      if (runs.length === 0) continue;
      if (runs.every(filled)) {
        own += 1;
        continue;
      }
      boxes.push({
        x: box.x,
        y: box.y,
        width: box.width,
        height: box.height,
        colour: hex(getComputedStyle(element).color),
      });
    }
    return { boxes, own };
  });
}

const CHAPTER_CASES = [
  {
    name: "tier 1 at 1280 x 800",
    viewport: { width: 1280, height: 800 },
    tier: 1,
    setup: "none",
  },
  {
    name: "tier 2 at 1280 x 800",
    viewport: { width: 1280, height: 800 },
    tier: 2,
    setup: "no-webgpu",
  },
  {
    name: "tier 2 on a touch screen at 375 x 812",
    viewport: { width: 375, height: 812 },
    tier: 2,
    setup: "touch",
  },
  // Tier 3 has no formations: the field chapter's held words lie over the
  // wordmark still, which has no veil of its own (D-143), and the contact
  // chapter's words over the real sky on a 2D canvas (D-146), so those two
  // chapters' states are measured there.
  {
    name: "tier 3 still at 1280 x 800",
    viewport: { width: 1280, height: 800 },
    tier: 3,
    setup: "save-data",
  },
  {
    name: "tier 3 still at 375 x 812",
    viewport: { width: 375, height: 812 },
    tier: 3,
    setup: "save-data",
  },
] as const;

// Where each formation is whole, as a scroll position: a chapter's progress
// through its section, the middle of a study row, or the making-of's frame in
// the middle of the screen. The hero's states come first:
// its progress runs from the page's top, and on its way to the middle the
// dot, swelling, passes behind the hero's words, above all on a phone, where
// it starts above the headline (runtime/story.ts, dotTravel). Every state
// must find at least one box to measure, so a broken selector fails instead
// of passing on nothing. own says words on their own surface must be in view,
// so a state that leaves them out cannot pass on an empty screen. The field
// chapter's label, tier readout and note hold on screen through the chapter
// with their own plates, over the mark gathering, the mark and the formed
// wordmark (runtime/story.ts, BLOOM_AT). The making-of's title and intro sit
// at the top of its section, over the flow: the field gathers into the frame
// only once most of it is on the screen (story-passes.ts, FRAME_SHARE).
// With the frame in the middle of the screen the veil is open over it, and
// the words beside or under it stand on the panel's own surface; whatever of
// the chapter's intro is still in view is measured over its plates.
const FORMED_STATES = [
  {
    name: "hero 0.1, the dot leaving its place",
    chapter: "hero",
    progress: 0.1,
  },
  {
    name: "hero 0.2, the dot gliding past the hero's words",
    chapter: "hero",
    progress: 0.2,
  },
  {
    name: "hero 0.35, the dot gliding past the hero's words",
    chapter: "hero",
    progress: 0.35,
  },
  {
    name: "hero 0.6, the dot swelling near the middle",
    chapter: "hero",
    progress: 0.6,
  },
  {
    name: "hero 0.95, the dot swollen at the middle by the scroll cue",
    chapter: "hero",
    progress: 0.95,
  },
  {
    name: "field, the label and readout over the mark gathering",
    chapter: "bloom",
    progress: (BLOOM_AT.released + BLOOM_AT.gathered) / 2,
  },
  {
    name: "field, the label, readout and note held over the mark",
    chapter: "bloom",
    progress: BLOOM_MARK_AT,
  },
  {
    name: "field, the label, readout and note held over the formed wordmark",
    chapter: "bloom",
    progress: calmProgress("bloom", 0),
    held: 3,
  },
  { name: "work, the making-of sheets", step: 0 },
  { name: "work, the coup-online cards", step: 1 },
  { name: "work, the archelab bubble", step: 2 },
  {
    name: "making-of 0.03, the title and intro",
    chapter: "making-of",
    progress: 0.03,
  },
  {
    name: "making-of, the mark formed in the frame, the words on their own panel",
    chapter: "making-of",
    stage: true,
    own: true,
  },
  {
    name: "about 0.4, the strands",
    chapter: "about",
    progress: 0.4,
  },
  {
    name: "about 0.6, the strands",
    chapter: "about",
    progress: 0.6,
  },
  {
    name: "contact 0.5, the sky",
    chapter: "contact",
    progress: 0.5,
  },
] as const;

/** A formed state's scroll position, as the page works it out. */
type Place =
  | { kind: "stage" }
  | { kind: "step"; step: number }
  | { kind: "chapter"; chapter: string; progress: number };

// 26 Dec 2026, 19:20 UTC: a star of full light stands behind the muted words
// on both tier 3 screens.
const STAR_BEHIND_WORDS_AT = Date.UTC(2026, 11, 26, 19, 20);

// The field needs about a second and a half to gather after a jump.
const FORMED_SETTLE_MS = 3_000;

for (const { name, viewport, tier, setup } of CHAPTER_CASES) {
  test(`REQ-A11Y-06 REQ-SCR-07 chapter text over the formed field keeps 4.5 to 1: ${name}`, async ({
    browser,
    baseURL,
  }) => {
    test.setTimeout(120_000 + FORMED_STATES.length * FRAMES * 2_000);
    const context = await browser.newContext({
      baseURL,
      ...(setup === "touch"
        ? { ...devices["Pixel 5"], deviceScaleFactor: 1 }
        : {}),
      viewport,
    });
    // This test's own context gets the stand-ins too.
    await quietServices(context);
    const page = await context.newPage();
    await withoutLoader(page);
    try {
      if (setup === "no-webgpu") {
        await page.addInitScript(() => {
          Reflect.deleteProperty(Navigator.prototype, "gpu");
        });
      }
      if (setup === "save-data") {
        await page.addInitScript(() => {
          Object.defineProperty(navigator, "connection", {
            value: { saveData: true },
            configurable: true,
          });
        });
      }
      // The sky is the real one, so tier 3 is measured at a moment when one of
      // its brightest stars stands behind the contact chapter's muted words.
      if (setup === "save-data") {
        await page.addInitScript((at) => {
          Date.now = () => at;
        }, STAR_BEHIND_WORDS_AT);
      }
      const states =
        setup === "save-data"
          ? FORMED_STATES.filter(
              (state) =>
                "chapter" in state &&
                (state.chapter === "bloom" || state.chapter === "contact"),
            )
          : FORMED_STATES;

      await page.goto("/");
      const field = page.locator(FIELD);
      await expect(field).toHaveAttribute("data-ready", "true", {
        timeout: 90_000,
      });
      const reason = await field.getAttribute("data-tier-reason");
      test.skip(
        (await field.getAttribute("data-tier")) !== String(tier),
        `This machine gave tier ${await field.getAttribute("data-tier")} (${reason}), not tier ${tier}`,
      );
      await expect(field).toHaveCSS("opacity", "1");
      const shipped = Number(
        await field.evaluate((element) =>
          getComputedStyle(element).getPropertyValue("--field-veil"),
        ),
      );

      const results: Array<{ state: string; worst: number }> = [];
      for (const state of states) {
        const place: Place =
          "stage" in state
            ? { kind: "stage" }
            : "step" in state
              ? { kind: "step", step: state.step }
              : {
                  kind: "chapter",
                  chapter: state.chapter,
                  progress: state.progress,
                };
        const top = await page.evaluate(
          ({ name, target }) => {
            if (target.kind === "stage") {
              const stage = document.querySelector("main [data-pass-stage]");
              if (stage === null) throw new Error(`No frame for ${name}`);
              const box = stage.getBoundingClientRect();
              return (
                box.top + window.scrollY + (box.height - window.innerHeight) / 2
              );
            }
            const middle = window.innerHeight / 2;
            const element = document.querySelector(
              target.kind === "step"
                ? `main [data-work-step="${target.step}"]`
                : `main [data-chapter="${target.chapter}"]`,
            );
            if (element === null) throw new Error(`No element for ${name}`);
            const box = element.getBoundingClientRect();
            // The hero's progress runs from the page's top to where its
            // bottom reaches the middle (story-progress.ts, resolveStory).
            if (target.kind === "chapter" && target.chapter === "hero") {
              return target.progress * (box.bottom + window.scrollY - middle);
            }
            const progress = target.kind === "step" ? 0.5 : target.progress;
            return box.top + window.scrollY - middle + progress * box.height;
          },
          { name: state.name, target: place },
        );
        await page.evaluate(
          (y) => window.scrollTo({ top: y, behavior: "instant" }),
          top,
        );
        await page.waitForTimeout(FORMED_SETTLE_MS);
        const chapter = await field.getAttribute("data-chapter");
        // On tier 3 the field the words lie over is a picture: the wordmark
        // still, or the contact chapter's drawn sky.
        if (setup === "save-data") {
          const picture = page.locator(
            chapter === "contact"
              ? '[data-part="tier-sky"][data-drawn]'
              : 'main [data-part="field-still"]',
          );
          await expect(picture).toHaveCSS("opacity", "1");
        }
        const { boxes, own } = await textOnField(page);

        const colours = [...new Set(boxes.map((box) => box.colour))];
        const brightest = new Map<string, { luminance: number; hex: string }>();
        const hidden = await page.addStyleTag({ content: HIDE_TEXT });
        for (let frame = 0; frame < FRAMES; frame += 1) {
          await page.waitForTimeout(FRAME_GAP_MS);
          const png = await page.screenshot();
          for (const colour of colours) {
            const stats = await pixelStats(
              page,
              png,
              boxes.filter((box) => box.colour === colour),
            );
            const seen = brightest.get(colour);
            if (seen === undefined || stats.maxLuminance >= seen.luminance) {
              brightest.set(colour, {
                luminance: stats.maxLuminance,
                hex: stats.brightest,
              });
            }
          }
        }
        await hidden.evaluate((element) =>
          element.parentNode?.removeChild(element),
        );

        // Every colour against the brightest pixel behind its own boxes.
        const ratios = colours.map((colour) => {
          const behind = brightest.get(colour);
          return {
            colour,
            boxes: boxes.filter((box) => box.colour === colour).length,
            behind: behind?.hex ?? "none",
            ratio: contrast(colour, behind?.luminance ?? 0),
          };
        });
        results.push({
          state: state.name,
          worst: Math.min(...ratios.map(({ ratio }) => ratio)),
        });
        console.log(
          `contrast chapters ${name} (${reason}) veil ${shipped} ${state.name} ` +
            `(field chapter ${chapter}, scroll ${Math.round(top)}): ` +
            `${boxes.length} text boxes over ${FRAMES} frames` +
            (own > 0 ? `, ${own} on their own surface left out` : "") +
            "; " +
            ratios
              .map(
                ({ colour, boxes: count, behind, ratio }) =>
                  `${colour} x${count} over ${behind} ${ratio.toFixed(2)} to 1`,
              )
              .join(", "),
        );
        expect(chapter, `the story reached ${state.name}`).toBe(
          "step" in state ? "work" : state.chapter,
        );
        expect(
          boxes.length,
          `${state.name}: text in view to measure`,
        ).toBeGreaterThan(0);
        // The held words are measured where they hold, over the wordmark.
        if ("held" in state) {
          const held = await page.evaluate(
            () =>
              [...document.querySelectorAll('main [data-plate="own"]')].filter(
                (element) => {
                  const box = element.getBoundingClientRect();
                  return (
                    box.height > 0 &&
                    box.top >= 0 &&
                    box.bottom <= window.innerHeight
                  );
                },
              ).length,
          );
          expect(held, `${state.name}: all held on screen`).toBe(state.held);
        }
        if ("own" in state) {
          expect(
            own,
            `${state.name}: words on their own surface are in view`,
          ).toBeGreaterThan(0);
        }
      }

      for (const { state, worst } of results) {
        expect(worst, state).toBeGreaterThanOrEqual(MINIMUM);
      }
    } finally {
      await context.close();
    }
  });
}

// While the field re-forms into a study it draws over the study page, which
// has no plates: the carry's veil alone keeps the page's words readable
// (CARRY_VEIL, D-213). The title's words and the picture wait for the
// particles that form them, so they are left out; every other line in view
// is measured from the moment the page has faded in to the re-form's end.
const CARRY_MOVES = 3;
// A browser window that Windows slows to a frame a second (something covers
// it) scatters instead, past CARRY_AWAIT_MS, or shows no carry at all, as it
// should (D-212). There is no re-form to measure then, so the study is
// opened again, this many times in all.
const CARRY_TRIES = 6;
const CARRY_MEASURE_FROM_MS = 420;

for (const tier of [1, 2] as const) {
  test(`REQ-A11Y-06 REQ-MOT-02 a study page's words keep 4.5 to 1 while the field re-forms over it, on tier ${tier}`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await withoutLoader(page);
    if (tier === 2) {
      await page.addInitScript(() => {
        Reflect.deleteProperty(Navigator.prototype, "gpu");
      });
    }
    await page.goto("/");
    const field = page.locator(FIELD);
    await expect(field).toHaveAttribute("data-ready", "true", {
      timeout: 90_000,
    });
    test.skip(
      (await field.getAttribute("data-tier")) !== String(tier),
      `This machine gave tier ${await field.getAttribute("data-tier")}`,
    );
    let worst = Infinity;
    let where = "nowhere";
    let measured = 0;
    let lit = 0;
    let move = 0;
    for (let tries = 0; move < CARRY_MOVES; tries += 1) {
      expect(tries, "openings with no re-form").toBeLessThan(CARRY_TRIES);
      const row = page.locator('article[aria-labelledby="study-coup-online"]');
      await row.locator('[data-stage="frame"]').scrollIntoViewIfNeeded();
      await page.waitForTimeout(2_500);
      // Noted on the page's own clock as the re-form starts.
      await page.evaluate((selector) => {
        const wrapper = document.querySelector(selector);
        if (wrapper === null) throw new Error("No field");
        const start = { at: 0, carry: "" };
        Object.defineProperty(window, "__reform", {
          value: start,
          configurable: true,
        });
        const watch = new MutationObserver(() => {
          const carry = wrapper.getAttribute("data-carry");
          if (carry !== "reform" && carry !== "scatter") return;
          start.at = performance.now();
          start.carry = carry;
          watch.disconnect();
        });
        watch.observe(wrapper, { attributeFilter: ["data-carry"] });
      }, FIELD);
      await row.locator('a[href="/work/coup-online"]').click();
      const since = () =>
        page.evaluate(() => {
          const { __reform } = window as Window & {
            __reform?: { at: number; carry: string };
          };
          return __reform === undefined || __reform.at === 0
            ? -1
            : performance.now() - __reform.at;
        });
      const goHome = async () => {
        await page
          .getByRole("link", { name: "T7SEN, home", exact: true })
          .click();
        await page.waitForURL((url) => url.pathname === "/");
      };
      const carry = await page
        .waitForFunction(
          () =>
            (window as Window & { __reform?: { carry: string } }).__reform
              ?.carry || null,
          undefined,
          { timeout: 5_000 },
        )
        .then((handle) => handle.jsonValue())
        .catch(() => "none");
      if (carry !== "reform") {
        console.log(`contrast re-form tier ${tier}: opened with ${carry}`);
        await page.waitForTimeout(CARRY_REFORM_MS);
        await goHome();
        continue;
      }
      const { boxes } = await textOnField(page);
      expect(boxes.length, "lines in view").toBeGreaterThan(3);
      const style = await page.addStyleTag({ content: HIDE_TEXT });
      const frames: Buffer[] = [];
      const times: number[] = [];
      for (;;) {
        const at = await since();
        if (at > CARRY_REFORM_MS) break;
        if (at < CARRY_MEASURE_FROM_MS) {
          await page.waitForTimeout(CARRY_MEASURE_FROM_MS - at);
          continue;
        }
        frames.push(await page.screenshot());
        times.push(Math.round(at));
      }
      expect(frames.length, "frames of the re-form").toBeGreaterThan(1);
      const colours = [...new Set(boxes.map(({ colour }) => colour))];
      for (const [index, png] of frames.entries()) {
        const all = await pixelStats(page, png);
        lit = Math.max(lit, all.maxLuminance);
        for (const colour of colours) {
          const own = boxes.filter((box) => box.colour === colour);
          const stats = await pixelStats(page, png, own);
          const ratio = contrast(colour, stats.maxLuminance);
          measured += 1;
          if (ratio < worst) {
            worst = ratio;
            where = `${colour} over ${stats.brightest}, move ${move + 1}, ${times[index]} ms into the re-form`;
          }
        }
      }
      await style.evaluate((element) => (element as Element).remove());
      await goHome();
      move += 1;
    }
    console.log(
      `contrast re-form tier ${tier}: worst ${worst.toFixed(2)} to 1 (${where}), ${measured} readings, brightest pixel on the page ${lit.toFixed(4)}`,
    );
    expect(lit, "the field was drawing").toBeGreaterThan(0.05);
    expect(worst).toBeGreaterThanOrEqual(MINIMUM);
  });
}
