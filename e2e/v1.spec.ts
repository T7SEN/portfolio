import { expect, test } from "@playwright/test";

import { pages } from "../src/content/pages";
import { v1 } from "../src/content/v1";
import { expectNoAxeViolations } from "./support/axe";
import { transitionsDone, withSoundHintSeen } from "./support/interface";
import { quietServices } from "./support/quiet";
import { wholePageRevealed } from "./support/reveals";

// PostHog answered here, the check a stand-in, the analytics card answered.
test.beforeEach(async ({ context }) => {
  await quietServices(context);
});

// The archive of v1 in a real browser (REQ-CNT-09): the before and after,
// then each page of v1 in its two views.

const { compare, gallery } = v1;

/** From here the two views of a page stand side by side (v1-gallery.tsx). */
const SIDE_BY_SIDE = 640;

test("REQ-CNT-09 REQ-SEO-05 /v1 opens with the before and after, then says what was left out of its pictures and which pages are not shown", async ({
  page,
}) => {
  await page.goto("/v1");
  const main = page.locator("main");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText(
    pages.v1.title,
  );
  await expect(main.getByRole("heading", { level: 2 })).toHaveText([
    compare.title,
    gallery.title,
  ]);
  const sides = main.locator("section#before-and-after li dl");
  await expect(sides).toHaveCount(2);
  for (const [at, side] of [compare.before, compare.after].entries()) {
    await expect(sides.nth(at)).toContainText(
      `${side.kilobytes} ${compare.figure.unit}`,
    );
  }
  for (const note of gallery.notes) {
    await expect(main.getByText(note, { exact: true })).toBeVisible();
  }
});

test("REQ-CNT-09 REQ-PERF-03 every page of v1 shows its desktop and its phone view, each its own file at its own proportions, with no sideways scroll", async ({
  page,
}) => {
  await page.goto("/v1");
  const figures = page.locator("section#gallery figure");
  await expect(figures).toHaveCount(gallery.shots.length);
  const isWide = (page.viewportSize()?.width ?? 0) >= SIDE_BY_SIDE;

  for (const [at, shot] of gallery.shots.entries()) {
    const figure = figures.nth(at);
    const boxes = [];
    for (const view of [shot.desktop, shot.phone]) {
      const image = figure.getByRole("img", { name: view.alt, exact: true });
      await image.scrollIntoViewIfNeeded();
      await expect
        .poll(
          () =>
            image.evaluate((element: HTMLImageElement) => ({
              path: new URL(element.currentSrc || "about:blank").pathname,
              width: element.naturalWidth,
              height: element.naturalHeight,
            })),
          { message: view.src },
        )
        .toEqual({ path: view.src, width: view.width, height: view.height });
      const box = await image.boundingBox();
      if (box === null) throw new Error(`${view.src} has no box`);
      expect(
        Math.abs(box.width / box.height - view.width / view.height),
        `${view.src} keeps its proportions`,
      ).toBeLessThan(0.02);
      boxes.push(box);
    }

    const [desktop, phone] = boxes;
    if (desktop === undefined || phone === undefined) {
      throw new Error(`${shot.id} lacks a view`);
    }
    // The phone view is never drawn as wide as the desktop one.
    expect(phone.width, shot.id).toBeLessThan(desktop.width);
    if (isWide) {
      expect(phone.x, shot.id).toBeGreaterThan(desktop.x + desktop.width);
      expect(Math.abs(phone.height - desktop.height), shot.id).toBeLessThan(3);
    }
    const caption = figure.locator("figcaption");
    await expect(caption).toContainText(shot.caption);
    await expect(caption).toContainText(shot.leftOut);
  }

  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("REQ-A11Y-01 /v1 passes axe from its first picture to its last", async ({
  page,
}) => {
  // The sound hint fades by its own clock, which a scan could land in.
  await withSoundHintSeen(page);
  await page.goto("/v1");
  await wholePageRevealed(page);
  await transitionsDone(page);
  await expectNoAxeViolations(page);
});

test("REQ-A11Y-01 with the browser's own text at 200 per cent, /v1 does not scroll sideways", async ({
  page,
  context,
}) => {
  // The browser's font size setting, which moves the rem breakpoints too; a
  // style on the page would not.
  const session = await context.newCDPSession(page);
  await session.send("Page.enable");
  await session.send("Page.setFontSizes", {
    fontSizes: { standard: 32, fixed: 26 },
  });
  await page.goto("/v1");
  await wholePageRevealed(page);
  const widths = await page.evaluate(() => ({
    rem: getComputedStyle(document.documentElement).fontSize,
    page: document.documentElement.scrollWidth,
    screen: document.documentElement.clientWidth,
  }));
  expect(widths.rem).toBe("32px");
  expect(widths.page).toBeLessThanOrEqual(widths.screen);
});
