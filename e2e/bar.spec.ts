import { expect, test, type Page } from "@playwright/test";

import { studies, studyHref } from "../src/content";
import {
  menuButton,
  openMenu,
  soundPanel,
  soundToggle,
  waitForHydration,
  withSoundHintSeen,
} from "./support/interface";
import { withLoaderScriptError } from "./support/loader";
import { quietServices } from "./support/quiet";
import { ROUTES } from "./support/routes";
import { afterTwoFrames } from "./support/tiers";

// The bar on every page (REQ-NAV-07): held on screen, out of the way on the way
// down and back on the first scroll up, saying where the page is, and never
// over what a link leads to or what has focus (REQ-A11Y-02).

const BAR = 'header[data-part="site-bar"]';
const STUDY = studyHref("coup-online");
/** The pages with a list of their own parts. */
const LISTED = [
  ...studies
    .filter(({ kind }) => kind === "full")
    .map(({ slug }) => studyHref(slug)),
  "/privacy",
];

test.beforeEach(async ({ context }) => {
  await quietServices(context);
  await withSoundHintSeen(context);
});

// No cover, by the helper that leaves the document alone: the development
// server's React never starts from one served again by the test, and these
// tests run there too while the bar is worked on.
async function open(page: Page, path: string): Promise<void> {
  await withLoaderScriptError(page);
  await page.goto(path);
  await waitForHydration(page);
  await expect(page.locator(BAR)).toHaveAttribute("data-live", "");
}

async function scrollTo(page: Page, top: number): Promise<void> {
  await page.evaluate(
    (y) => window.scrollTo({ top: y, behavior: "instant" }),
    top,
  );
}

const barBox = (page: Page) =>
  page.locator(BAR).evaluate((bar) => {
    const { top, bottom } = bar.getBoundingClientRect();
    return { top: Math.round(top), bottom: Math.round(bottom) };
  });

/** Away, then back: one scroll down, one short scroll up. */
async function comeBack(page: Page, down: number): Promise<void> {
  await scrollTo(page, down);
  await expect.poll(async () => (await barBox(page)).bottom).toBeLessThan(1);
  await scrollTo(page, down - 60);
  await expect
    .poll(async () => (await barBox(page)).bottom)
    .toBeGreaterThan(55);
}

for (const route of ROUTES) {
  test(`REQ-NAV-07 ${route.path}: the bar at the top, away on the way down, back on the first scroll up, at the page's end too`, async ({
    page,
  }) => {
    await open(page, route.path);
    const bar = page.locator(BAR);
    const height = await bar.evaluate(
      (element) => (element as HTMLElement).offsetHeight,
    );
    expect(await barBox(page)).toEqual({ top: 0, bottom: height });
    await expect(bar).not.toHaveAttribute("data-stuck", "");

    const most = await page.evaluate(
      () =>
        document.documentElement.scrollHeight -
        document.documentElement.clientHeight,
    );
    test.skip(most < height + 80, "The page fits the screen");
    for (const down of [Math.round(most / 2), most]) {
      if (down <= height + 60) continue;
      await comeBack(page, down);
      await expect(bar).toHaveAttribute("data-stuck", "");
      await expect(page.locator('[data-part="bar-ground"]')).toHaveCSS(
        "opacity",
        "1",
      );
      await expect(page.locator('[data-part="bar-place"]')).not.toBeEmpty();
    }
    await scrollTo(page, 0);
    await expect.poll(() => barBox(page)).toEqual({ top: 0, bottom: height });
    // The page keeps the height it had: the bar holds without moving it.
    expect(
      await bar.evaluate((element) => (element as HTMLElement).offsetHeight),
    ).toBe(height);
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);
  });
}

test("REQ-NAV-07 the bar names the home page's chapters and a study's parts as they are read", async ({
  page,
  isMobile,
}) => {
  const place = page.locator('[data-part="bar-place"]');
  await open(page, "/");
  for (const [id, words] of [
    ["work", "02 / Work"],
    ["about", "04 / About"],
  ] as const) {
    await page.locator(`#${id}`).evaluate((element) =>
      window.scrollTo({
        top: (element as HTMLElement).offsetTop,
        behavior: "instant",
      }),
    );
    await expect(place).toHaveText(words);
  }
  await open(page, STUDY);
  await page
    .locator("#approach")
    .evaluate((element) => element.scrollIntoView());
  await expect(place).toHaveText("Coup Online study / Approach");
  await expect(place.locator('[data-lead="page"]')).toBeVisible({
    visible: !isMobile,
  });
});

for (const path of LISTED) {
  test(`REQ-A11Y-02 ${path}: a link to a part leads clear of the bar, the title level with the list beside it`, async ({
    page,
    isMobile,
  }) => {
    await open(page, path);
    const links = page.locator('nav[data-reveal] a[href^="#"]');
    const count = await links.count();
    expect(count).toBeGreaterThan(4);
    // The list rises in as it first shows; its place is read once it is there.
    await links.first().scrollIntoViewIfNeeded();
    await page.locator('nav[data-reveal]:has(a[href^="#"])').evaluate(
      (list) =>
        new Promise<void>((resolve) => {
          let still = 0;
          const look = () => {
            still = getComputedStyle(list).transform === "none" ? still + 1 : 0;
            if (still > 20) resolve();
            else requestAnimationFrame(look);
          };
          look();
        }),
    );
    // Backwards, since a move up the page is what brings the bar over it.
    for (let index = count - 2; index > 0; index -= 1) {
      const id = (await links.nth(index).getAttribute("href")) ?? "";
      await page.evaluate(
        (hash) => document.querySelector(hash)?.scrollIntoView(),
        id,
      );
      const gap = await page.evaluate((hash) => {
        const part = document.querySelector(hash)!.getBoundingClientRect().top;
        const list = document
          .querySelector('nav[data-reveal]:has(a[href^="#"])')!
          .getBoundingClientRect().top;
        const h = document
          .querySelector('[data-part="bar-ground"]')!
          .getBoundingClientRect().height;
        return { part, list, h };
      }, id);
      expect(gap.part, id).toBeGreaterThan(gap.h);
      // Level to the pixel: a scroll position is rounded, a box is not.
      if (!isMobile) {
        expect(Math.abs(gap.list - gap.part), id).toBeLessThanOrEqual(1);
      }
    }
  });
}

// Every page, with nothing moving, so a step needs no wait for the bar or a
// glide; /about again as most visitors have it, and a study with text twice
// its size, where the bar is taller too.
for (const { path, isMoving, scale } of [
  ...ROUTES.map(({ path }) => ({ path, isMoving: false, scale: "100%" })),
  { path: "/about", isMoving: true, scale: "100%" },
  { path: STUDY, isMoving: false, scale: "200%" },
]) {
  test(`REQ-A11Y-02 WCAG 2.4.11 ${path}, ${isMoving ? "in motion" : "calm"}, text at ${scale}: focus moved back up the page never lands under the bar, and a bar with focus stays`, async ({
    page,
  }) => {
    if (!isMoving) await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, path);
    await page.evaluate((fontSize) => {
      document.documentElement.style.fontSize = fontSize;
    }, scale);
    await page.locator("footer a").last().focus();
    const seen = new Set<string>();
    let hasReachedBar = false;
    for (let step = 0; step < 90; step += 1) {
      await page.keyboard.press("Shift+Tab");
      // The bar and Lenis settle before the place is read.
      if (isMoving) await page.waitForTimeout(350);
      else await afterTwoFrames(page);
      const at = await page.evaluate((selector) => {
        const focused = document.activeElement;
        const bar = document.querySelector(selector)!;
        if (focused === null || focused === document.body) return null;
        const box = focused.getBoundingClientRect();
        // The browser scrolls a text box until its caret shows, not the whole
        // box, so its first line is what has to be clear.
        const first =
          focused instanceof HTMLTextAreaElement
            ? box.top + Number.parseFloat(getComputedStyle(focused).paddingTop)
            : box.top;
        // What covers the page is the ground: the bar's own box runs on past
        // it with empty padding, which the pointer goes through.
        const edge = bar
          .querySelector('[data-part="bar-ground"]')!
          .getBoundingClientRect();
        return {
          name: `${focused.tagName} ${focused.textContent?.trim().slice(0, 30)}, ${Math.round(box.top)} to ${Math.round(box.bottom)}, the bar to ${Math.round(edge.bottom)}`,
          inBar: bar.contains(focused),
          // A block taller than the room under the bar cannot stand whole in
          // it; it has to be seen there, over more than half of that room.
          clear:
            !bar.hasAttribute("data-stuck") ||
            (box.height > innerHeight - edge.bottom
              ? Math.min(box.bottom, innerHeight) -
                  Math.max(box.top, edge.bottom) >
                (innerHeight - edge.bottom) / 2
              : first >= edge.bottom),
          shown: box.top >= 0 && box.bottom <= innerHeight,
        };
      }, BAR);
      if (at === null) break;
      seen.add(at.name);
      if (at.inBar) {
        hasReachedBar = true;
        expect(at.shown, at.name).toBe(true);
        break;
      }
      expect(at.clear, at.name).toBe(true);
    }
    expect(seen.size).toBeGreaterThan(5);
    expect(hasReachedBar, "focus came back to the bar").toBe(true);
  });
}

test("REQ-NAV-07 REQ-SND-01 an open sound panel keeps the bar, and its switches work over the page", async ({
  page,
}) => {
  await open(page, STUDY);
  await comeBack(page, 1200);
  await soundToggle(page).click();
  await expect(soundPanel(page)).toBeVisible();
  await scrollTo(page, 1800);
  await expect(page.locator(BAR)).toHaveAttribute("data-away", "");
  await page.waitForTimeout(400);
  expect((await barBox(page)).bottom).toBeGreaterThan(55);
  // On top where it is: a click at its middle reaches it.
  const onTop = await soundPanel(page).evaluate((panel) => {
    const box = panel.getBoundingClientRect();
    const hit = document.elementFromPoint(
      box.left + box.width / 2,
      box.top + box.height / 2,
    );
    return panel.contains(hit);
  });
  expect(onTop).toBe(true);
});

test("REQ-NAV-03 REQ-MOT-07 opened from anywhere on the page, the menu's Close lands on Menu", async ({
  page,
}) => {
  await open(page, STUDY);
  await comeBack(page, 1200);
  const menu = await menuButton(page).evaluate((button) => {
    const { left, top } = button.getBoundingClientRect();
    return { left, top };
  });
  const dialog = await openMenu(page);
  const close = await dialog
    .locator('[data-part="menu-close"]')
    .evaluate((button) => {
      const { left, top } = button.getBoundingClientRect();
      return { left, top };
    });
  expect(close.left).toBeCloseTo(menu.left, 0);
  // Under a pointer either of the two can be lifted by its 2 px hover.
  expect(Math.abs(close.top - menu.top)).toBeLessThanOrEqual(2);
});

test("REQ-A11Y-03 REQ-A11Y-04 in calm mode and under reduced motion the bar comes and goes at once", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, STUDY);
  for (const part of [BAR, '[data-part="bar-ground"]']) {
    await expect(page.locator(part)).toHaveCSS("transition-duration", "0s");
  }
  await comeBack(page, 1200);
  await expect(page.locator('[data-part="bar-place"] > span')).toHaveCSS(
    "animation-name",
    "none",
  );
});

for (const [name, size] of [
  ["320 px wide", { width: 320, height: 568 }],
  ["a phone held sideways", { width: 740, height: 360 }],
  ["1024 px wide", { width: 1024, height: 700 }],
] as const) {
  test(`REQ-A11Y-01 ${name}, and with text twice its size: the place keeps clear of the mark and the controls`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await open(page, STUDY);
    await comeBack(page, 1400);
    for (const scale of ["100%", "200%"]) {
      await page.evaluate((fontSize) => {
        document.documentElement.style.fontSize = fontSize;
      }, scale);
      const at = await page.locator(BAR).evaluate((bar) => {
        const box = (selector: string) =>
          bar.querySelector(selector)!.getBoundingClientRect();
        const words = box('[data-part="bar-place"] > span');
        const width = document.documentElement;
        return {
          words: words.width === 0 ? null : words,
          logo: box("a svg"),
          nav: box("nav"),
          past: width.scrollWidth - width.clientWidth,
        };
      });
      expect(at.past, scale).toBeLessThanOrEqual(0);
      if (at.words === null) continue;
      const besideNav =
        at.words.right <= at.nav.left || at.nav.top >= at.words.bottom;
      expect(besideNav, `${scale} controls`).toBe(true);
      expect(at.words.left, `${scale} mark`).toBeGreaterThanOrEqual(
        at.logo.right,
      );
    }
  });
}

// The size of the screen the page is read in, the text's size, and whether the
// bar holds there.
for (const [width, height, scale, holds] of [
  [1280, 800, "200%", true],
  [812, 375, "100%", true],
  [1280, 400, "100%", true],
  [320, 256, "100%", true],
  [375, 812, "150%", false],
  [375, 812, "200%", false],
  [320, 568, "200%", false],
  [812, 375, "200%", false],
] as const) {
  test(`REQ-NAV-07 REQ-A11Y-01 WCAG 1.4.10 at ${width} by ${height} with text at ${scale} the bar ${holds ? "takes no more than a quarter of the screen, its controls whole in it" : "would cover too much, so it scrolls away with the page"}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await open(page, STUDY);
    await page.evaluate((fontSize) => {
      document.documentElement.style.fontSize = fontSize;
    }, scale);
    const bar = page.locator(BAR);
    if (!holds) {
      await expect(bar).not.toHaveAttribute("data-live", "");
      await scrollTo(page, 1400);
      await scrollTo(page, 1300);
      await afterTwoFrames(page);
      await expect(bar).toHaveCSS("position", "relative");
      expect((await barBox(page)).bottom).toBeLessThan(0);
      return;
    }
    await scrollTo(page, 1400);
    await afterTwoFrames(page);
    await scrollTo(page, 1300);
    await page.waitForTimeout(400);
    const at = await bar.evaluate((element) => {
      const ground = element
        .querySelector('[data-part="bar-ground"]')!
        .getBoundingClientRect();
      return {
        top: ground.top,
        bottom: ground.bottom,
        room: Number.parseFloat(
          getComputedStyle(document.documentElement).scrollPaddingTop,
        ),
        controls: [...element.querySelectorAll("a, nav > ul > li")].map(
          (control) => {
            const box = control.getBoundingClientRect();
            return box.top >= 0 && box.bottom <= ground.bottom;
          },
        ),
      };
    });
    expect(at.top).toBeCloseTo(0, 0);
    expect(at.bottom).toBeLessThanOrEqual(height / 4);
    // Less than its usual 56 px where the screen has little height.
    if (height < 480) expect(at.bottom).toBeLessThan(56);
    expect(at.controls).not.toContain(false);
    expect(at.room).toBeGreaterThan(at.bottom);
  });
}

test("REQ-A11Y-06 REQ-NAV-07 on the held bar the place keeps 4.5 to 1 and the controls 3 to 1, even with pure white under its ground", async ({
  page,
}) => {
  await open(page, "/");
  await comeBack(page, 2400);
  const ratios = await page.locator(BAR).evaluate((bar) => {
    const paint = document.createElement("canvas").getContext("2d", {
      willReadFrequently: true,
    })!;
    // The colours as they come out over white, one on top of the other.
    const over = (...colours: string[]) => {
      paint.fillStyle = "#fff";
      paint.fillRect(0, 0, 1, 1);
      for (const colour of colours) {
        paint.fillStyle = colour;
        paint.fillRect(0, 0, 1, 1);
      }
      const [r = 0, g = 0, b = 0] = paint.getImageData(0, 0, 1, 1).data;
      const [lr = 0, lg = 0, lb = 0] = [r, g, b].map((value) => {
        const share = value / 255;
        return share <= 0.04045
          ? share / 12.92
          : ((share + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
    };
    const ground = getComputedStyle(
      bar.querySelector('[data-part="bar-ground"]')!,
    ).backgroundColor;
    const ratio = (element: Element) => {
      const behind = over(ground);
      const own = over(ground, getComputedStyle(element).color);
      return (Math.max(own, behind) + 0.05) / (Math.min(own, behind) + 0.05);
    };
    return {
      words: [...bar.querySelectorAll('[data-part="bar-place"] span')].map(
        ratio,
      ),
      controls: [...bar.querySelectorAll("a, nav > ul > li button")].map(ratio),
    };
  });
  // The words, and the chapter's number in its own colour.
  expect(ratios.words.length).toBeGreaterThan(1);
  expect(Math.min(...ratios.words)).toBeGreaterThanOrEqual(4.5);
  expect(ratios.controls.length).toBeGreaterThan(3);
  expect(Math.min(...ratios.controls)).toBeGreaterThanOrEqual(3);
});

test("REQ-A11Y-06 REQ-NAV-07 in a contrast theme the bar's ground is solid, in the theme's own colour, with an edge", async ({
  page,
}) => {
  await page.emulateMedia({ forcedColors: "active" });
  await open(page, STUDY);
  await comeBack(page, 1200);
  const ground = page.locator('[data-part="bar-ground"]');
  const canvas = await page.evaluate(() => {
    const probe = document.createElement("div");
    probe.style.background = "Canvas";
    document.body.append(probe);
    const colour = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return colour;
  });
  await expect(ground).toHaveCSS("background-color", canvas);
  await expect(ground).toHaveCSS("border-block-end-width", "1px");
  await expect(page.locator('[data-part="bar-place"]')).not.toBeEmpty();
});

test("REQ-CNT-01 REQ-NAV-07 on paper there is no bar", async ({ page }) => {
  await open(page, STUDY);
  await comeBack(page, 1200);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(BAR)).toBeHidden();
  await expect(page.locator("h1")).toBeVisible();
});

test.describe("with scripts off", () => {
  test.use({ javaScriptEnabled: false });

  test("REQ-CNT-01 the bar scrolls away with the page", async ({ page }) => {
    await page.goto(STUDY);
    const bar = page.locator(BAR);
    await expect(bar).toBeVisible();
    await expect(bar).toHaveCSS("position", "relative");
  });
});
