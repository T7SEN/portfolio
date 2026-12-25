import { expect, test, type Locator, type Page } from "@playwright/test";

import { ENGINE_ENTRY, findDeferredLibraries } from "../scripts/budget-lib.mjs";
import { findPhysicalInCss } from "../scripts/class-scan-lib.mjs";
import { fullStudies, studies, studyHref } from "../src/content";
import { about } from "../src/content/about";
import { heroCopy, STATIC_TIER } from "../src/content/hero";
import { pages } from "../src/content/pages";
import { site } from "../src/content/site";
import {
  LOADER_ATTRIBUTE,
  LOADER_OFF_ATTRIBUTE,
} from "../src/components/loader/loader-config";
import {
  cardSettled,
  interceptAnalytics,
  withCardAnswered,
} from "./support/analytics";
import { expectNoAxeViolations } from "./support/axe";
import { stubTurnstile } from "./support/contact";
import {
  DIALOG_CODE_MS,
  menuButton,
  openMenu,
  paletteInput,
  paletteRow,
  transitionsDone,
  waitForHydration,
  withSoundHintSeen,
} from "./support/interface";
import {
  COVER,
  holdEngine,
  LIFT_TIMEOUT_MS,
  reachOf,
  waitForLift,
  withCalmKey,
  withoutLoader,
} from "./support/loader";
import { wholePageRevealed } from "./support/reveals";
import { ROUTES, SHORT_STUDIES } from "./support/routes";
import { scrollAtRest } from "./support/story";
import { ENGINE_TIMEOUT_MS, waitForFieldShown } from "./support/tiers";

const HERO = heroCopy(STATIC_TIER);

// How long "from the first frame" may take once the HTML is parsed.
const FIRST_FRAME_MS = 1_000;

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error(`${locator} has no layout box`);
  return box;
}

// Every load of the home page shows the loader's cover, which holds the
// hero's links back until it lifts (REQ-LOAD-01, D-144). Every test here
// opens its pages with the loader's inline script emptied (withoutLoader),
// as a blocked script leaves them, so the home page shows no cover, as with
// calm mode or reduced motion; a test that opens a tab of its own gets the
// cover. From P6 no tab sends anything to the analytics service
// (interceptAnalytics answers it), and the security check's script is a
// stand-in, so no test here waits on Cloudflare (e2e/contact.spec.ts and
// e2e/security.spec.ts load the real one). Each tab is a first visit, so the
// analytics card shows, as it does for a new visitor.
test.beforeEach(async ({ page, context }) => {
  await withoutLoader(page);
  await interceptAnalytics(context, { mode: "quiet" });
  await stubTurnstile(context);
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  for (const route of ROUTES) {
    test(`REQ-CNT-01 ${route.path} shows its h1 and main text in the static HTML`, async ({
      page,
    }) => {
      await page.goto(route.path);

      if (route.path === "/") {
        expect(route.h1).toBe("Real-time worlds, built for your GPU.");
      }
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        route.h1,
      );
      await expect(
        page.locator("main").getByText(route.body, { exact: true }).first(),
      ).toBeVisible();
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
    });
  }
});

test("REQ-CNT-02 /work loads no three.js and no engine code", async ({
  page,
}) => {
  const scripts: Promise<{ url: string; source: string }>[] = [];

  page.on("response", (response) => {
    const type = response.headers()["content-type"] ?? "";
    if (
      response.request().resourceType() === "script" ||
      type.includes("javascript")
    ) {
      scripts.push(
        response.text().then((source) => ({ url: response.url(), source })),
      );
    }
  });

  // Idle, so chunks loaded after first content are caught too.
  await page.goto("/work", { waitUntil: "networkidle" });
  const loaded = await Promise.all(scripts);

  expect(loaded.length).toBeGreaterThan(0);
  for (const { url, source } of loaded) {
    const libraries = findDeferredLibraries(source);
    expect(libraries, url).not.toContain("three.js");
    // Chunk names are hashes, so the engine is found by what its code holds.
    expect(libraries, url).not.toContain(ENGINE_ENTRY);
  }
});

test("REQ-NAV-01 REQ-LOAD-01 on every load of the home page, See the work and Skip intro are reachable once the cover lifts, and nothing on the cover reaches them sooner", async ({
  context,
}) => {
  test.setTimeout(LIFT_TIMEOUT_MS + 30_000);
  // A tab of its own, whose pages keep the loader's script.
  const tab = await context.newPage();
  // The engine is held until the cover has been tried, so it is still up.
  const engine = await holdEngine(tab, "hold");
  try {
    await tab.goto("/", { waitUntil: "domcontentloaded" });
    const links = [HERO.primaryAction, HERO.cornerControl].map((name) =>
      tab.getByRole("link", { name, exact: true }),
    );
    await expect(tab.locator(COVER)).toHaveAttribute("data-loader-owned", "");
    for (const link of links) {
      expect(await reachOf(link)).toEqual({
        inert: true,
        underCover: true,
        hit: false,
      });
      const box = await boxOf(link);
      await tab.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    }
    for (const key of ["Tab", "Enter", "Tab", "Enter"]) {
      await tab.keyboard.press(key);
    }
    await expect(tab).toHaveURL(/\/$/);
    await expect(tab.locator("html")).toHaveAttribute(LOADER_ATTRIBUTE, "up");

    engine.release();
    await waitForLift(tab);
    for (const link of links) {
      await expect(link).toBeInViewport({
        ratio: 1,
        timeout: FIRST_FRAME_MS,
      });
      expect(await reachOf(link)).toEqual({
        inert: false,
        underCover: false,
        hit: true,
      });
    }

    // Skip intro glides to the work chapter and brings focus with it.
    await links[1]?.click();
    await expect(tab).toHaveURL(/#work$/);
    await expect(tab.locator("#work")).toBeFocused();
    await expect(tab.locator("#work")).toBeInViewport();
    await scrollAtRest(tab);

    await tab.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await links[0]?.click();
    await expect(tab).toHaveURL(/\/work$/);
    await expect(tab.getByRole("heading", { level: 1 })).toHaveText(
      pages.work.title,
    );
  } finally {
    engine.release();
    await tab.close();
  }
});

for (const route of ROUTES.filter(({ path }) => path !== "/")) {
  test(`REQ-NAV-01 REQ-LOAD-01 a load of ${route.path} shows no cover, and the bar's home link and Menu are reachable from the first frame`, async ({
    context,
  }) => {
    const tab = await context.newPage();
    try {
      await tab.goto(route.path, { waitUntil: "domcontentloaded" });
      await expect(tab.locator(COVER)).toHaveCount(0);
      await expect(tab.locator("html")).toHaveAttribute(
        LOADER_OFF_ATTRIBUTE,
        "route",
      );
      for (const link of [
        tab.getByRole("link", { name: "T7SEN, home", exact: true }),
        menuButton(tab),
      ]) {
        await expect(link).toBeInViewport({
          ratio: 1,
          timeout: FIRST_FRAME_MS,
        });
        expect(await reachOf(link)).toEqual({
          inert: false,
          underCover: false,
          hit: true,
        });
      }
    } finally {
      await tab.close();
    }
  });
}

test("REQ-NAV-01 on the home page with no cover (the loader's script emptied, as a blocked script leaves it), See the work is in view from the first frame and reaches /work in one click", async ({
  page,
}) => {
  // As soon as the HTML is parsed, before load or idle; the short timeout
  // means an intro that holds the link back fails the test.
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const seeTheWork = page.getByRole("link", {
    name: HERO.primaryAction,
    exact: true,
  });

  await expect(seeTheWork).toBeInViewport({
    ratio: 1,
    timeout: FIRST_FRAME_MS,
  });
  await seeTheWork.click();

  await expect(page).toHaveURL(/\/work$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    pages.work.title,
  );
});

test.describe("on a short phone screen", () => {
  // A 375 by 667 phone with its browser bars showing leaves about 548 px.
  test.use({ viewport: { width: 375, height: 548 } });

  test("REQ-NAV-01 on the home page with no cover (the loader's script emptied), See the work and Skip intro are both in view from the first frame", async ({
    page,
  }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    for (const name of [HERO.primaryAction, HERO.cornerControl]) {
      await expect(
        page.getByRole("link", { name, exact: true }),
      ).toBeInViewport({ ratio: 1, timeout: FIRST_FRAME_MS });
    }
  });
});

// A home page with no cover whose motion is on exists only in a test: a
// visitor's page either holds the cover until the field is in, or is calm
// and shows none. So the first click a visitor can make on Skip intro is
// checked in calm mode here, where the page jumps, and after the cover's
// lift in the test before this block, where it glides.
test("REQ-NAV-01 REQ-A11Y-04 on the home page in calm mode, which shows no cover, Skip intro is in view from the first frame and moves to the work section in one click", async ({
  page,
}) => {
  await withCalmKey(page);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.locator(COVER)).toBeHidden();
  const skipIntro = page.getByRole("link", {
    name: HERO.cornerControl,
    exact: true,
  });

  await expect(skipIntro).toBeInViewport({ ratio: 1, timeout: FIRST_FRAME_MS });
  await skipIntro.click();

  await expect(page).toHaveURL(/#work$/);
  await expect(page.locator("#work")).toBeInViewport();
});

// A click that landed after the hero had hydrated and before the scroll
// story had started once began the browser's own smooth scroll, which
// the story's first measurement (ScrollTrigger.refresh) cut short near the
// top. The section scroller now aims a glide cut short again at its
// scrollend (scroll-to-section.ts, D-197).
test("REQ-NAV-01 on the home page with no cover (the loader's script emptied), Skip intro is in view from the first frame and moves to the work section in one click", async ({
  page,
}) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const skipIntro = page.getByRole("link", {
    name: HERO.cornerControl,
    exact: true,
  });

  await expect(skipIntro).toBeInViewport({ ratio: 1, timeout: FIRST_FRAME_MS });
  await skipIntro.click();

  await expect(page).toHaveURL(/#work$/);
  await expect(page.locator("#work")).toBeInViewport();
});

// Puts the top of a home chapter this far below the top of the screen.
function placeChapter(page: Page, id: string, below: number) {
  return page.evaluate(
    ([part, offset]) => {
      const chapter = document.getElementById(part);
      if (chapter === null) throw new Error(`no chapter ${part}`);
      const top = Math.round(
        chapter.getBoundingClientRect().top + window.scrollY - offset,
      );
      window.scrollTo({ top, behavior: "instant" });
      return top;
    },
    [id, below] as const,
  );
}

test("REQ-NAV-06 on the home page the address follows the chapter being read, the plain / on the hero, scrolls nothing and adds no step to the history", async ({
  page,
}) => {
  await page.goto("/");
  await waitForHydration(page);
  const steps = await page.evaluate(() => history.length);

  for (const id of ["field", "work", "making-of", "about", "contact"]) {
    await placeChapter(page, id, -1);
    await expect(page).toHaveURL(new RegExp(`/#${id}$`));
  }
  // The address changes and the page stays where it was put.
  const top = await placeChapter(page, "work", -200);
  await expect(page).toHaveURL(/\/#work$/);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.scrollY)).toBeCloseTo(top, 0);

  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await expect(page).toHaveURL(/\/$/);
  expect(await page.evaluate(() => history.length)).toBe(steps);
});

// The router drops a move under way when the address is written, so a link
// pressed while the page still moved between chapters did nothing.
for (const way of ["the footer's link", "the menu", "the palette"] as const) {
  test(`REQ-NAV-06 REQ-NAV-01 a move from the home page through ${way} arrives, though the page scrolls to another chapter before the new page has loaded`, async ({
    page,
  }) => {
    await withCardAnswered(page);
    // The menu's study rows are links of their own; the footer's link and
    // the menu's page links are one component.
    const study = fullStudies[1];
    if (study === undefined) throw new Error("No second full study.");
    const to =
      way === "the menu"
        ? { href: studyHref(study.slug), heading: study.title }
        : { href: site.privacy.href, heading: pages.privacy.heading };
    // A slow network: nothing of the new page arrives until it is let go.
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(new RegExp(`${to.href}\\?_rsc=`), async (route) => {
      await held;
      await route.continue();
    });
    try {
      await page.goto("/");
      await waitForHydration(page);
      await placeChapter(page, "about", -1);
      await expect(page).toHaveURL(/\/#about$/);

      if (way === "the palette") {
        await page.keyboard.press("Control+K");
        await expect(paletteInput(page)).toBeFocused({
          timeout: DIALOG_CODE_MS,
        });
        await paletteInput(page).fill("privacy");
        await expect(paletteRow(page, /privacy/i).first()).toHaveAttribute(
          "aria-selected",
          "true",
        );
        await page.keyboard.press("Enter");
      } else if (way === "the menu") {
        const menu = await openMenu(page);
        await menu.locator(`[data-part="menu-row"][href="${to.href}"]`).click();
      } else {
        await page
          .getByRole("contentinfo")
          .getByRole("link", { name: site.privacy.label, exact: true })
          .click();
      }
      await placeChapter(page, "work", -1);
      await page.waitForTimeout(500);
      release();
      await expect(page).toHaveURL(new RegExp(`${to.href}$`));
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        to.heading,
      );
    } finally {
      release();
    }
  });
}

test("REQ-NAV-06 on the home page a press on the logo takes back a move that has not arrived, and the address follows the chapters again", async ({
  page,
}) => {
  await withCardAnswered(page);
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/privacy\?_rsc=/, async (route) => {
    await held;
    await route.continue().catch(() => undefined);
  });
  try {
    await page.goto("/");
    await waitForHydration(page);
    await placeChapter(page, "about", -1);
    await expect(page).toHaveURL(/\/#about$/);
    await page
      .getByRole("contentinfo")
      .getByRole("link", { name: site.privacy.label, exact: true })
      .click();
    await page
      .locator('[data-part="site-bar"]')
      .getByRole("link", { name: site.names.logoLink })
      .click();
    // The logo's own move ends at the top of the page, on a busy machine
    // after the first scroll here, so each place is taken until it holds.
    for (const id of ["work", "about"]) {
      await expect(async () => {
        await placeChapter(page, id, -1);
        await expect(page).toHaveURL(new RegExp(`/#${id}$`), {
          timeout: 1_000,
        });
      }).toPass({ timeout: 10_000 });
    }
  } finally {
    release();
  }
});

test("REQ-NAV-06 REQ-LOAD-01 a load of /#about keeps its address while the cover holds the page at the top, then lands on About with it", async ({
  context,
}) => {
  test.setTimeout(LIFT_TIMEOUT_MS + 30_000);
  // A tab of its own, whose pages keep the loader's script.
  const tab = await context.newPage();
  const engine = await holdEngine(tab, "hold");
  try {
    await tab.goto("/#about", { waitUntil: "domcontentloaded" });
    await expect(tab.locator(COVER)).toHaveAttribute("data-loader-owned", "");
    await waitForHydration(tab);
    await tab.mouse.wheel(0, 400);
    await tab.waitForTimeout(300);
    await expect(tab).toHaveURL(/\/#about$/);

    engine.release();
    await waitForLift(tab);
    await expect(tab.locator("#about")).toBeInViewport();
    await tab.waitForTimeout(300);
    await expect(tab).toHaveURL(/\/#about$/);
    // The address follows the page from here on.
    await tab.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await expect(tab).toHaveURL(/\/$/);
  } finally {
    engine.release();
    await tab.close();
  }
});

for (const study of SHORT_STUDIES) {
  test(`REQ-CNT-04 ${studyHref(study.slug)} fits one screen`, async ({
    page,
  }, testInfo) => {
    await page.goto(studyHref(study.slug));
    const viewport = page.viewportSize();
    if (!viewport) throw new Error("the project sets no viewport");
    const article = await boxOf(page.locator("main article"));

    testInfo.annotations.push({
      type: "article",
      description: `height ${Math.round(article.height)} px, bottom ${Math.round(article.y + article.height)} px, viewport ${viewport.width} by ${viewport.height}`,
    });
    expect(article.y + article.height).toBeLessThanOrEqual(viewport.height);
  });
}

// Phones take the smaller file of each screenshot, so the picture never
// holds back the page on a slow network; each file shows at the size the
// content states, so nothing moves when it arrives.
for (const study of fullStudies) {
  const shot = study.screenshot;
  if (typeof shot === "string") continue;
  test(`REQ-CNT-03 REQ-PERF-01 ${studyHref(study.slug)} shows its screenshot at its stored size, the smaller file on a phone`, async ({
    page,
  }) => {
    await page.goto(studyHref(study.slug));
    const image = page.locator("main figure img");
    await expect(image).toHaveAttribute("alt", shot.alt);
    await image.scrollIntoViewIfNeeded();
    await expect(image).toHaveJSProperty("complete", true);
    const shown = await image.evaluate((element) => {
      const img = element as HTMLImageElement;
      return {
        file: new URL(img.currentSrc).pathname,
        size: [img.naturalWidth, img.naturalHeight],
      };
    });
    const viewport = page.viewportSize();
    if (!viewport) throw new Error("the project sets no viewport");
    const file = viewport.width < 640 ? shot.phone : shot;
    expect(shown).toEqual({ file: file.src, size: [file.width, file.height] });
  });
}

// How a study in progress looks is checked with a made-up one, in
// src/components/study/study-in-progress.test.tsx.
test("REQ-CNT-04 /work and each short study's page say In progress for a study in progress and for no other", async ({
  page,
}) => {
  await page.goto("/work");
  for (const study of SHORT_STUDIES) {
    await expect(
      page.locator(`tr[data-study="${study.slug}"]`).getByText("In progress"),
      `${study.slug} on /work`,
    ).toHaveCount(study.inProgress ? 1 : 0);
  }
  for (const study of SHORT_STUDIES) {
    await page.goto(studyHref(study.slug));
    const article = page.locator("main article");
    await expect(
      article.getByRole("heading", { level: 1, name: study.title }),
    ).toBeVisible();
    await expect(
      article.getByText("In progress", { exact: true }),
      `${study.slug} on its page`,
    ).toHaveCount(study.inProgress ? 1 : 0);
    if (study.inProgress) {
      await expect(
        article.getByText(study.status, { exact: true }),
      ).toBeVisible();
    }
  }
});

test("REQ-CNT-08 /about offers the CV on request, and no page links to a CV file", async ({
  page,
}) => {
  await page.goto("/about");
  await expect(page.getByText(about.cv.text, { exact: true })).toBeVisible();
  await expect(
    page.getByRole("link", { name: about.cv.link.label, exact: true }),
  ).toHaveAttribute("href", about.cv.link.href);

  const cvLinks: string[] = [];
  // Every route is opened in turn, eleven of them: room for a busy machine.
  test.setTimeout(90_000);
  for (const route of ROUTES) {
    await page.goto(route.path);
    const anchors = await page.locator("a").evaluateAll((elements) =>
      elements.map((element) => ({
        href: element.getAttribute("href") ?? "",
        download: element.hasAttribute("download"),
      })),
    );
    expect(anchors.length).toBeGreaterThan(0);
    for (const { href, download } of anchors) {
      if (download || /\.(?:pdf|docx?)(?:[?#]|$)/i.test(href)) {
        cvLinks.push(`${route.path}: ${href || "(download)"}`);
      }
    }
  }
  expect(cvLinks).toEqual([]);
});

for (const route of ROUTES) {
  test(`REQ-A11Y-01 ${route.path} has zero axe violations and no horizontal scroll`, async ({
    page,
  }, testInfo) => {
    // Above the wait for the field, so a slow field fails on that bound.
    if (route.hasField) test.setTimeout(ENGINE_TIMEOUT_MS + 30_000);
    // The sound hint comes and goes by its own clock, and a scan that lands
    // in one of its fades reads it at part strength.
    await withSoundHintSeen(page);
    await page.goto(route.path);
    // The scan and the screenshot are of the page with its field in place,
    // or with every block revealed: a hidden one is not read. The home
    // page's chapters are scanned one by one in e2e/story.spec.ts.
    if (route.hasField) await waitForFieldShown(page);
    else await wholePageRevealed(page);
    // And of a first visit, so with the analytics card once it has faded
    // in; on the home page it gives way to the hero and is unseen at the top.
    await cardSettled(page);
    await transitionsDone(page);
    await expectNoAxeViolations(page);

    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    await page.screenshot({
      path: testInfo.outputPath(`${route.name}.png`),
      fullPage: true,
    });
    expect(overflow).toBe(0);
  });

  test(`REQ-A11Y-02 ${route.path} has the skip link as its first Tab stop, moving focus to main`, async ({
    page,
  }) => {
    await page.goto(route.path);
    await page.keyboard.press("Tab");

    const skipLink = page.getByRole("link", {
      name: "Skip to content",
      exact: true,
    });
    await expect(skipLink).toBeFocused();
    await expect(skipLink).toBeInViewport({ ratio: 1 });

    await page.keyboard.press("Enter");
    await expect(page.locator("main#main")).toBeFocused();
  });
}

// The focus ring glows from the first frame it is drawn: nothing fades it in
// (REQ-A11Y-02). Tailwind's transition-colors lists outline-color, so a ring
// colour that arrived with focus would transition from the element's own
// colour; the lavender primary pill showed a dark ring for its first frames.
test("REQ-A11Y-02 the focus ring is glow from its first frame on every focusable element, with no colour transition", async ({
  page,
}) => {
  await page.goto("/");
  const glow = "rgb(167, 139, 250)";
  // Every element that takes focus on the home page, by Tab, and the
  // lavender primary pill among them.
  const primary = page
    .locator("main")
    .getByRole("link", { name: HERO.primaryAction, exact: true });
  await expect(primary).toBeVisible();
  const seen: string[] = [];
  let reachedPrimary = false;
  let wentRound = false;
  // Tab until focus leaves the page's last stop for the browser (body); the
  // cap only stops a loop that never gets there, and fails it.
  for (let stop = 0; stop < 120; stop += 1) {
    await page.keyboard.press("Tab");
    const ring = await page.evaluate(() => {
      const element = document.activeElement;
      if (element === null || element === document.body) return null;
      // A role pill of the contact form draws its radio's ring round the
      // whole pill, which is the radio's label.
      const drawn =
        element instanceof HTMLInputElement && element.type === "radio"
          ? (element.closest("label") ?? element)
          : element;
      const style = getComputedStyle(drawn);
      const fading = drawn
        .getAnimations()
        .filter(
          (animation) =>
            animation instanceof CSSTransition &&
            (animation.transitionProperty === "outline-color" ||
              animation.transitionProperty === "outline"),
        ).length;
      return {
        name: `${element.tagName.toLowerCase()} ${(drawn.textContent ?? "").trim().slice(0, 40)}`,
        colour: style.outlineColor,
        style: style.outlineStyle,
        width: style.outlineWidth,
        fading,
      };
    });
    if (ring === null) {
      wentRound = true;
      break;
    }
    seen.push(ring.name);
    expect(ring, `${ring.name}: the ring as it is first drawn`).toMatchObject({
      colour: glow,
      style: "solid",
      width: "2px",
      fading: 0,
    });
    if (ring.name.includes(HERO.primaryAction)) reachedPrimary = true;
  }
  expect(wentRound, `Tab reached the page's end in ${seen.length} stops`).toBe(
    true,
  );
  expect(seen.length).toBeGreaterThan(5);
  expect(reachedPrimary, "the primary pill took focus").toBe(true);
});

test("REQ-I18N-01 the shipped CSS has no physical left or right rules", async ({
  page,
}) => {
  await page.goto("/");
  // The stylesheet is inlined into the HTML (next.config.ts, inlineCss), so
  // its rules are read from the style elements; a linked stylesheet, should
  // one appear, is fetched and read too.
  const inline = await page
    .locator("style")
    .evaluateAll((styles) => styles.map((style) => style.textContent ?? ""));
  const hrefs = await page
    .locator('link[rel="stylesheet"]')
    .evaluateAll((links) =>
      links.map((link) => (link as HTMLLinkElement).href),
    );
  const sheets = [
    ...inline.map((css, index) => ({ name: `style ${index + 1}`, css })),
  ];
  for (const href of hrefs) {
    sheets.push({
      name: href,
      css: await (await page.request.get(href)).text(),
    });
  }
  // The site's own sheet is there: Tailwind's utilities and the tokens.
  expect(sheets.some(({ css }) => css.includes("--color-void"))).toBe(true);

  const hits: string[] = [];
  for (const { name, css } of sheets) {
    for (const hit of findPhysicalInCss(css))
      hits.push(`${name}: ${hit.match}`);
  }
  expect(hits).toEqual([]);
});

test("REQ-A11Y-01 REQ-A11Y-02 an unknown page returns 404 with one h1, the skip link and zero axe violations", async ({
  page,
}) => {
  // Nothing that fades may be partway through when the scan reads it.
  await withSoundHintSeen(page);
  const response = await page.goto("/work/no-such-study");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Page not found",
  );
  await cardSettled(page);
  await transitionsDone(page);
  await expectNoAxeViolations(page);

  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("link", { name: "Skip to content", exact: true }),
  ).toBeFocused();
});

// The contact address with its Copy button. "Address copied." clears after 4 s
// (COPIED_MS in src/components/pages/copy-address.tsx); "Could not copy."
// stays until the next press.
const CLEARED_WITHIN_MS = 10_000;
const FAILED_HELD_MS = 6_000;

test.describe("the /contact address", () => {
  const { address } = pages.contact;

  // The address block: the mail link, the Copy button and the line that
  // says what a press did. From P6 the page also holds the message form,
  // with status regions of its own and, with scripts off, the address
  // again, so each test looks inside this block.
  const addressBlock = (page: Page) =>
    page.locator('main div:has(> p[role="status"])').filter({
      has: page.getByRole("link", { name: address.email, exact: true }),
    });

  test("REQ-A11Y-01 REQ-A11Y-05 Copy puts the address on the clipboard, says so politely and clears the line again", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto("/contact");
    const block = addressBlock(page);
    await expect(block).toHaveCount(1);

    await expect(
      block.getByRole("link", { name: address.email, exact: true }),
    ).toHaveAttribute("href", address.href);
    const button = block.getByRole("button", {
      name: address.copy.name,
      exact: true,
    });
    await expect(button).toHaveText(address.copy.label);
    await expect(button).toHaveAttribute("data-state", "idle");
    const box = await boxOf(button);
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    const status = block.getByRole("status");
    await expect(status).toHaveText("");

    await button.click();
    await expect(status).toHaveText(address.copy.copied);
    await expect(button).toHaveAttribute("data-state", "copied");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      address.email,
    );

    // A second press says it again.
    await button.click();
    await expect(status).toHaveText(address.copy.copied);

    await expect(status).toHaveText("", { timeout: CLEARED_WITHIN_MS });
    await expect(button).toHaveAttribute("data-state", "idle");
  });

  test("REQ-A11Y-05 a clipboard that refuses gives the failed line with its way forward, and it stays", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: () =>
            Promise.reject(new DOMException("Refused", "NotAllowedError")),
        },
      });
    });
    await page.goto("/contact");
    const block = addressBlock(page);
    const button = block.getByRole("button", {
      name: address.copy.name,
      exact: true,
    });
    const status = block.getByRole("status");

    await button.click();
    await expect(status).toHaveText(address.copy.failed);
    await expect(button).toHaveAttribute("data-state", "failed");
    await page.waitForTimeout(FAILED_HELD_MS);
    await expect(status).toHaveText(address.copy.failed);
  });

  test.describe("without JavaScript", () => {
    test.use({ javaScriptEnabled: false });

    test("REQ-CNT-01 the address is a mail link and no Copy button shows, since it could not work", async ({
      page,
    }) => {
      await page.goto("/contact");
      await expect(
        addressBlock(page).getByRole("link", {
          name: address.email,
          exact: true,
        }),
      ).toHaveAttribute("href", address.href);
      // Neither the Copy button nor the form's Send: both need a script.
      await expect(page.locator("main").getByRole("button")).toHaveCount(0);
    });
  });
});

for (const route of ROUTES) {
  test(`REQ-PRIV-07 ${route.path} links to the privacy page from its footer`, async ({
    page,
  }) => {
    // A visitor who has answered the analytics card: until then it lies
    // over this corner of the footer, and holds a Privacy link of its own
    // (e2e/consent.spec.ts).
    await withCardAnswered(page);
    await page.goto(route.path);
    const link = page
      .getByRole("contentinfo")
      .getByRole("link", { name: site.privacy.label, exact: true });
    await expect(link).toHaveAttribute("href", site.privacy.href);
    expect((await boxOf(link)).height).toBeGreaterThanOrEqual(44);
    if (route.path === site.privacy.href) return;

    await link.click();
    await expect(page).toHaveURL(new RegExp(`${site.privacy.href}$`));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      pages.privacy.heading,
    );
  });
}

test("REQ-PRIV-07 the privacy page's contents mark the part being read, none at the top, and follow the scroll", async ({
  page,
}) => {
  await withCardAnswered(page);
  await page.goto(site.privacy.href);
  const contents = page.getByRole("navigation", { name: "On this page" });
  const marked = contents.locator('a[aria-current="location"]');
  await expect(contents.getByRole("link")).toHaveCount(7);
  await expect(marked).toHaveCount(0);

  await page.locator("#storage").scrollIntoViewIfNeeded();
  await page.evaluate(() =>
    document.getElementById("storage")?.scrollIntoView({ block: "start" }),
  );
  await expect(marked).toHaveText("Your browser");

  await contents.getByRole("link", { name: "Common questions" }).click();
  await expect(marked).toHaveText("Common questions");
  // At the page's end the last part is the one being read.
  await page.evaluate(() =>
    window.scrollTo({ top: document.documentElement.scrollHeight }),
  );
  await expect(marked).toHaveText("Questions");
});

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A /work study link's name, exactly: its column word, then the project
 * ("Full study, Coup Online"). The link carries it as its label, so no
 * space comes before the comma.
 */
function studyLinkName(label: string, title: string): RegExp {
  return new RegExp(`^${escaped(label)}, ${escaped(title)}$`);
}

/** Every row of the /work table: its key and its study link's name and href. */
const WORK_ROWS = [
  ...studies.map((study) => ({
    key: study.slug,
    title: study.title,
    link: studyLinkName(study.listing.studyLabel, study.title),
    href: studyHref(study.slug),
  })),
  {
    key: "v1",
    title: pages.work.table.v1.title,
    link: studyLinkName(
      pages.work.table.v1.link.label,
      pages.work.table.v1.title,
    ),
    href: pages.work.table.v1.link.href,
  },
];

test("REQ-CNT-02 REQ-CNT-07 REQ-A11Y-01 /work lists every study, then the archive, in one table named by its heading, each study link named with its project", async ({
  page,
}) => {
  await page.goto("/work");
  const table = page.getByRole("table", {
    name: pages.work.heading,
    exact: true,
  });
  await expect(table).toHaveCount(1);
  const { headers } = pages.work.table;
  expect(
    await table
      .getByRole("columnheader")
      .evaluateAll((cells) => cells.map((cell) => cell.textContent)),
  ).toEqual([
    headers.number,
    headers.project,
    headers.what,
    headers.builtWith,
    headers.study,
  ]);
  expect(
    await table
      .locator("tbody tr")
      .evaluateAll((rows) => rows.map((row) => row.getAttribute("data-study"))),
  ).toEqual(WORK_ROWS.map((row) => row.key));

  for (const row of WORK_ROWS) {
    const tableRow = table.locator(`tbody tr[data-study="${row.key}"]`);
    await expect(
      tableRow.getByRole("rowheader", { name: row.title, exact: true }),
    ).toHaveCount(1);
    const link = tableRow.getByRole("link", { name: row.link });
    await expect(link).toHaveAttribute("href", row.href);
    expect((await boxOf(link)).height, row.key).toBeGreaterThanOrEqual(44);
  }
});

test.describe("on a 320 px phone", () => {
  test.use({ viewport: { width: 320, height: 568 } });

  test("REQ-A11Y-01 REQ-I18N-01 /work stacks each row's cells beside its number, with no sideways scroll and every study link 44 px tall", async ({
    page,
  }, testInfo) => {
    await page.goto("/work");
    await page.evaluate(() => document.fonts.ready);
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    await page.screenshot({
      path: testInfo.outputPath("work-320.png"),
      fullPage: true,
    });
    expect(overflow).toBe(0);

    // The header row is hidden from sight below 1024 px; its cells keep
    // their names for assistive technology.
    const table = page.getByRole("table", {
      name: pages.work.heading,
      exact: true,
    });
    expect((await boxOf(table.locator("thead"))).height).toBeLessThanOrEqual(1);
    await expect(table.getByRole("columnheader")).toHaveCount(5);

    for (const row of WORK_ROWS) {
      const tableRow = table.locator(`tbody tr[data-study="${row.key}"]`);
      const number = await boxOf(tableRow.locator("td").first());
      const title = await boxOf(tableRow.getByRole("rowheader"));
      const what = await boxOf(tableRow.locator("td").nth(1));
      const link = await boxOf(tableRow.getByRole("link", { name: row.link }));
      const line = `${row.key}: number at ${Math.round(number.x)}, title ${Math.round(title.x)} to ${Math.round(title.x + title.width)} from ${Math.round(title.y)}, what ${Math.round(what.x)} from ${Math.round(what.y)}, link ${Math.round(link.height)} px tall`;
      testInfo.annotations.push({ type: "stacked", description: line });
      // The number at the start, the cells in one column after it, each
      // under the one before.
      expect(number.x + number.width, line).toBeLessThanOrEqual(title.x + 1);
      expect(Math.abs(what.x - title.x), line).toBeLessThanOrEqual(1);
      expect(what.y, line).toBeGreaterThanOrEqual(title.y + title.height - 1);
      expect(title.x + title.width, line).toBeLessThanOrEqual(320);
      expect(link.height, line).toBeGreaterThanOrEqual(44);
    }
  });
});
