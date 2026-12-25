import { expect, type Page } from "@playwright/test";

import {
  REVEAL_WAITING,
  REVEALS_MODE,
} from "../../src/components/motion/reveal-marks";

import { scrollThrough } from "./motion";

/**
 * Scrolls a page with page reveals to its foot, waits until every title and
 * block is whole and every lazy picture has loaded, and goes back to the top.
 * A block below the first screen waits at opacity 0, where an accessibility
 * scan reads no contrast, so a scan of a whole page calls this first. Not for
 * the home page, which has no page reveals.
 */
export async function wholePageRevealed(page: Page): Promise<void> {
  await expect(page.locator("main")).toHaveAttribute(REVEALS_MODE, /./, {
    timeout: 15_000,
  });
  await scrollThrough(page, { step: 480, pauseMs: 60, settleMs: 0 });
  await expect
    .poll(
      () =>
        page.locator("main").evaluate((main, waiting) => {
          const unseen = [...main.querySelectorAll<HTMLElement>("*")].filter(
            (element) =>
              element.hasAttribute(waiting) ||
              (element.style.opacity !== "" &&
                getComputedStyle(element).opacity !== "1") ||
              (element instanceof HTMLImageElement && !element.complete),
          );
          return unseen.length;
        }, REVEAL_WAITING),
      { message: "parts still hidden or loading", timeout: 15_000 },
    )
    .toBe(0);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
}
