import { expect, test, type Locator, type Page } from "@playwright/test";

import { fullStudies, shortStudies, studyNumber } from "../src/content";
import { contactFormCopy } from "../src/content/contact-form";
import { heroCopy, STATIC_TIER } from "../src/content/hero";
import { isMarker } from "../src/content/markers";
import { pages } from "../src/content/pages";
import { site } from "../src/content/site";
import { sky as skyCopy } from "../src/content/sky";
import { story } from "../src/content/story";
import { BLOOM_ROOMS } from "../src/engine/runtime/story";
import * as catalogue from "../src/engine/sky/catalogue";
import * as maths from "../src/engine/sky/sky";
import { PASSES } from "../src/engine/story";
import { expectNoAxeViolations } from "./support/axe";
import {
  goThroughMenu,
  MENU_WORK,
  menuButton,
  paletteButton,
  soundToggle,
} from "./support/interface";
import { withoutLoader } from "./support/loader";
import {
  calmToggle,
  chapterInLayout,
  chapterOrder,
  chapterRooms,
  fixedElements,
  focusedView,
  GLIDE_PLACES,
  goToChapter,
  hasLenis,
  heldScreenAt,
  hiddenTitleParts,
  LENIS_CLASS,
  lenisWasMade,
  readChapterWrites,
  readLenisClasses,
  recordChapterWrites,
  recordLenisClasses,
  scrollAtRest,
  scrollDuring,
  scrollPositionsFor,
  scrollToPlace,
  STORY_TIMEOUT_MS,
  waitForStory,
  type StoryPlace,
} from "./support/story";
import {
  afterTwoFrames,
  asTier2,
  asTier3,
  ENGINE_TIMEOUT_MS,
  FIELD,
  FIELD_FOLLOW_MS,
  frameRateEvents,
  nextFrameRateEvent,
  STILL,
  waitForField,
  waitForFieldShown,
} from "./support/tiers";
import { quietServices } from "./support/quiet";

// The home page's scroll story in the gate, headless, at 1280 and 375 px.
// Frame rates, the shapes the field forms and stirring are measured headed
// (e2e/headed/story.spec.ts); here the page's own signals are read: the
// chapter the field's wrapper mirrors, Lenis's class on html, the titles and
// the frameRate events.
test.describe.configure({ timeout: 120_000 });

// Every tab opens the home page with no loader cover: withoutLoader
// serves each page with its inline script emptied, as a blocked script
// leaves it. e2e/loader.spec.ts covers the cover (REQ-LOAD-01).
test.beforeEach(async ({ context }) => {
  await withoutLoader(context);
  await quietServices(context);
});

const HERO = heroCopy(STATIC_TIER);
const constellationNames: Readonly<Record<string, string>> =
  skyCopy.constellations;

// Longer than two frameRate intervals, so a running field always reports
// inside it.
const QUIET_MS = 2_500;
// Layout rounds to fractions of a pixel, and each measure is rounded again.
const ROOM_TOLERANCE_PX = 2;
// The least held stretch that still holds the field chapter's screen for a
// while, as a share of the screen's height.
const LEAST_HELD = 0.25;
// Time for the field to glide to a chapter before its screenshot.
const GLIDE_MS = 1_500;
// A January evening over AlUla, and where the contact chapter's title stands
// on the screen as its sky is read.
const SKY_TIME = new Date("2026-01-15T18:00:00Z");
const SKY_PLACES = [300, -400] as const;
// The traced one too, and where a phone has room for its name.
const TRACE_PLACES = [300, 200, -400] as const;

/** The progress at which a chapter is shown: the hero at the top. */
function showAt(chapter: string): number {
  return chapter === "hero" ? 0 : 0.5;
}

/** Waits until every revealed title and each of its words is whole. */
async function expectTitlesShown(page: Page) {
  await expect
    .poll(() => hiddenTitleParts(page), { timeout: 5_000 })
    .toEqual([]);
}

test("REQ-SCR-01 the six chapters run in order, each but the field chapter as tall as its content, the field chapter alone with a held stretch, whose screen keeps its words, no other screen's height without text, and the field's wrapper follows the scroll into each", async ({
  page,
}, testInfo) => {
  test.setTimeout(ENGINE_TIMEOUT_MS + 90_000);
  await page.goto("/");

  // Every section of the page is a chapter, in story order: the services
  // are in the contact chapter.
  const sections = await page
    .locator("main > section")
    .evaluateAll((elements) =>
      elements.map((element) => element.getAttribute("data-chapter")),
    );
  expect(sections).toEqual([...chapterOrder]);
  // The first chapter reaches the wrapper from layout, before the story runs.
  await expect(page.locator(FIELD)).toHaveAttribute("data-chapter", "hero");

  const report = await waitForFieldShown(page);
  await waitForStory(page);
  await page.evaluate(() => document.fonts.ready);

  const view = await page.evaluate(() => window.innerHeight);
  const rooms = await chapterRooms(page);
  const line =
    `chapter-rooms ${testInfo.project.name} (field tier ${report.tier}, ${report.reason}), ${view} px screen: ` +
    rooms
      .map(
        ({ chapter, top, height, content, held, emptiest, emptiestAt }) =>
          `${chapter} at ${top} px, ${height} px tall for ${content} px of content` +
          (held > 0 ? `, held for ${held} px` : "") +
          `, ${emptiest} px without text from ${emptiestAt} px`,
      )
      .join("; ");
  console.log(line);
  testInfo.annotations.push({ type: "chapter-rooms", description: line });
  expect(rooms.map(({ chapter }) => chapter)).toEqual([...chapterOrder]);

  for (const room of rooms) {
    if (room.chapter === "bloom") continue;
    // As tall as its content and its own padding, with no room of its own.
    expect(
      room.height - room.content,
      `${room.chapter} is taller than its content. ${line}`,
    ).toBeLessThanOrEqual(ROOM_TOLERANCE_PX);
    // Only the field chapter holds a screen: the page scrolls past the rest
    // at its own speed (REQ-SCR-02).
    expect(room.held, `${room.chapter} holds a screen. ${line}`).toBe(0);
    // No stretch a screen high without a line of text.
    expect(
      room.emptiest,
      `${room.chapter} has a screen without text. ${line}`,
    ).toBeLessThan(view);
  }

  // The hero is its first screen and no more: the field chapter starts at
  // the screen's foot.
  const hero = rooms[0];
  expect((hero?.top ?? 0) + (hero?.height ?? 0), line).toBeLessThanOrEqual(
    view + ROOM_TOLERANCE_PX,
  );

  // The field chapter's room is the timeline the field forms the mark and
  // the wordmark in (runtime/story.ts), and its screen holds through part
  // of it.
  const field = rooms.find(({ chapter }) => chapter === "bloom");
  const width = await page.evaluate(() => window.innerWidth);
  // The lg breakpoint, 64rem.
  const room = width >= 1024 ? BLOOM_ROOMS.desktop : BLOOM_ROOMS.phone;
  expect(
    Math.abs((field?.height ?? 0) - room * view),
    `the field chapter is ${room} screens. ${line}`,
  ).toBeLessThanOrEqual(ROOM_TOLERANCE_PX);
  expect(field?.held ?? 0, line).toBeGreaterThan(LEAST_HELD * view);

  // Through its held stretch, the screen keeps the label, the tier readout
  // and the note in view, each with its words, so no screen there is
  // without text.
  for (const at of [0, 0.5, 1]) {
    await expect
      .poll(
        async () => {
          const { viewHeight, texts } = await heldScreenAt(page, at);
          return texts.map(
            ({ text, top, bottom }) =>
              text !== "" && top >= 0 && bottom <= viewHeight,
          );
        },
        {
          message: `the held screen's words at ${at} of its stretch`,
          timeout: 5_000,
        },
      )
      .toEqual([true, true, true]);
  }

  for (const chapter of chapterOrder) {
    await goToChapter(page, chapter, showAt(chapter));
    await page.waitForTimeout(GLIDE_MS);
    await page.screenshot({
      path: testInfo.outputPath(`story-${chapter}.png`),
    });
    if (chapter === "hero") {
      // Near its end, with the field chapter's top just below the middle of
      // the screen, the hero is still the chapter. Reached from the field
      // chapter, so the story has to write the hero again.
      await goToChapter(page, "bloom");
      await goToChapter(page, "hero", 0.9);
    }
  }

  // Every title the story revealed on the way is whole (REQ-CNT-01).
  await expectTitlesShown(page);
});

test("REQ-SCR-01 REQ-NAV-01 REQ-A11Y-05 the chapters carry their labels 01 to 05 in story order, each region and heading named by its words", async ({
  page,
}) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });

  // The label as written, before CSS sets it in capitals: the number and its
  // slash, hidden from assistive technology, then the chapter's name.
  const labels = await page
    .locator("main > section[data-chapter]")
    .evaluateAll((sections) =>
      sections.map((section) => {
        const number = [
          ...section.querySelectorAll('span[aria-hidden="true"]'),
        ].find((span) => /^\d\d \/ $/.test(span.textContent ?? ""));
        return {
          chapter: section.getAttribute("data-chapter"),
          label: number?.parentElement?.textContent ?? null,
        };
      }),
    );
  expect(labels).toEqual(
    chapterOrder.map((chapter) => ({
      chapter,
      label:
        chapter === "hero"
          ? null
          : `${story.labels[chapter].number} / ${story.labels[chapter].name}`,
    })),
  );
  expect(
    chapterOrder
      .filter((chapter) => chapter !== "hero")
      .map((chapter) => story.labels[chapter].number),
  ).toEqual(["01", "02", "03", "04", "05"]);

  // Each region by the name the preview gives it; the field chapter's heading
  // is its label, read as the name alone.
  const { home } = pages;
  const regions: Array<{ chapter: string; region: string; heading: string }> = [
    { chapter: "hero", region: site.names.intro, heading: "" },
    {
      chapter: "bloom",
      region: site.names.field,
      heading: story.labels.bloom.name,
    },
    { chapter: "work", region: home.work.title, heading: home.work.title },
    {
      chapter: "making-of",
      region: home.makingOf.title,
      heading: home.makingOf.title,
    },
    {
      chapter: "about",
      region: pages.about.heading,
      heading: pages.about.heading,
    },
    {
      chapter: "contact",
      region: home.contact.title,
      heading: home.contact.title,
    },
  ];
  for (const { chapter, region, heading } of regions) {
    const section = page.getByRole("region", { name: region, exact: true });
    await expect(section, chapter).toHaveAttribute("data-chapter", chapter);
    if (heading !== "") {
      await expect(
        section.getByRole("heading", { level: 2, name: heading, exact: true }),
        chapter,
      ).toHaveCount(1);
    }
  }

  // The work chapter: one framed row per full study, the steps of the
  // chapter in study order, then the short studies, which are not steps.
  const work = page.locator('main > section[data-chapter="work"]');
  const steps = work.locator("[data-work-step]");
  expect(
    await steps.evaluateAll((items) =>
      items.map((item) => item.getAttribute("data-work-step")),
    ),
  ).toEqual(fullStudies.map((_study, index) => String(index)));
  for (const [index, study] of fullStudies.entries()) {
    const row = steps.nth(index);
    await expect(row.locator('[data-stage="frame"]')).toHaveCount(1);
    await expect(row.locator('[data-stage="frame"]')).toHaveAttribute(
      "aria-hidden",
      "true",
    );
    await expect(
      row.getByRole("heading", { level: 3, name: study.title, exact: true }),
    ).toHaveCount(1);
    // The row's mono label: its number, a hidden dot, its kind.
    expect(
      await row
        .locator("p")
        .first()
        .evaluate((label) => label.textContent),
    ).toBe(`${studyNumber(study.slug)} · ${study.listing.kind}`);
  }
  for (const study of shortStudies) {
    const card = work.getByRole("article", { name: study.title, exact: true });
    await expect(card).toHaveCount(1);
    await expect(card.locator("[data-stage]")).toHaveCount(0);
    expect(
      await card.evaluate(
        (element) => element.closest("[data-work-step]") === null,
      ),
      `${study.title} is not a step`,
    ).toBe(true);
  }
  await expect(
    work.getByRole("link", {
      name: home.work.archive.link.label,
      exact: true,
    }),
  ).toHaveAttribute("href", home.work.archive.link.href);
});

test("REQ-SCR-01 REQ-TIER-03 on forced tier 3 the field's wrapper follows the story through every chapter", async ({
  page,
}) => {
  test.setTimeout(ENGINE_TIMEOUT_MS + 60_000);
  await asTier3(page);
  await page.goto("/");
  expect((await waitForField(page)).tier).toBe(3);
  await expect(page.locator(STILL)).toHaveCount(1);
  await waitForStory(page);

  for (const chapter of [...chapterOrder, ...[...chapterOrder].reverse()]) {
    await goToChapter(page, chapter, showAt(chapter));
  }
  await expect(page.locator(STILL)).toHaveCount(1);
});

test("REQ-SCR-02 REQ-SCR-03 a wheel moves the page exactly its own distance while Lenis smooths it", async ({
  page,
  isMobile,
}, testInfo) => {
  test.skip(isMobile, "Lenis and the mouse wheel are desktop only");
  test.setTimeout(ENGINE_TIMEOUT_MS + 60_000);
  await page.goto("/");
  await waitForStory(page);
  await expect(page.locator("html")).toHaveClass(LENIS_CLASS, {
    timeout: STORY_TIMEOUT_MS,
  });
  // Wheel only once the tier is settled: while the tier 1 probe draws the
  // full field, many browsers sharing one GPU in the gate left the page
  // without frames for over 2 s, and a glide then counted too few positions.
  await waitForFieldShown(page);
  await page.mouse.move(640, 400);

  for (const delta of [400, -150, 600]) {
    const before = await page.evaluate(() => window.scrollY);
    // Every distinct position until the page has rested for 600 ms.
    const glide = page.evaluate(
      () =>
        new Promise<{ positions: number[]; ms: number }>((resolve) => {
          const positions = [window.scrollY];
          const start = performance.now();
          let changedAt: number | null = null;
          const tick = (now: number) => {
            if (window.scrollY !== positions.at(-1)) {
              positions.push(window.scrollY);
              changedAt = now;
            }
            const rested = changedAt !== null && now - changedAt > 600;
            if (rested || now - start > 8_000) {
              resolve({ positions, ms: (changedAt ?? now) - start });
            } else {
              requestAnimationFrame(tick);
            }
          };
          requestAnimationFrame(tick);
        }),
    );
    await page.mouse.wheel(0, delta);
    const { positions, ms } = await glide;
    const after = positions.at(-1) ?? before;

    const line =
      `wheel ${testInfo.project.name}: delta ${delta} px moved the page ` +
      `${after - before} px through ${positions.length - 1} positions in ${Math.round(ms)} ms`;
    console.log(line);
    testInfo.annotations.push({ type: "wheel", description: line });
    expect(Math.abs(after - before - delta), line).toBeLessThanOrEqual(1);
    // Lenis glides there over several frames rather than jumping.
    expect(positions.length, line).toBeGreaterThan(3);
  }
});

test("REQ-SCR-02 the story pins nothing and never moves the page by itself, over the making-of's frame too", async ({
  page,
}, testInfo) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  // The static page's own fixed and sticky elements, such as the field and
  // the field chapter's held screen.
  // The site's own scrollbar (D-228) is chrome, not a pin: it mounts after
  // first content on a fine pointer, so it too may come before this reads
  // the page or after, and is counted apart.
  const isRail = (element: string) =>
    element.startsWith(`div[data-part="scroll-rail"]`);
  // So is the site's bar, which holds on screen by its own CSS once its
  // script runs (REQ-NAV-02).
  const isBar = (element: string) =>
    element.startsWith(`header[data-part="site-bar"]`);
  const isApart = (element: string) => isRail(element) || isBar(element);
  const before = (await fixedElements(page)).filter(
    (element) => !isApart(element),
  );
  await waitForStory(page);

  const places: StoryPlace[] = [
    { chapter: "bloom", progress: 0.02 },
    { chapter: "bloom", progress: 0.97 },
    { step: 1, local: 0.03 },
    { step: 2, local: 0.95 },
    { chapter: "making-of", progress: 0.02 },
    { chapter: "making-of", progress: 0.4 },
    { chapter: "making-of", progress: 0.6 },
    { chapter: "about", progress: 0.98 },
  ];
  for (const place of places) {
    const top = await scrollToPlace(page, place);
    const positions = await scrollPositionsFor(page, 1_500);
    expect(positions, JSON.stringify(place)).toHaveLength(1);
    expect(Math.abs((positions[0] ?? 0) - top)).toBeLessThan(1);
  }

  expect(await page.locator(".pin-spacer").count()).toBe(0);
  const after = await fixedElements(page);
  testInfo.annotations.push({
    type: "fixed",
    description: `fixed or sticky before the story: ${before.join(", ")}; after: ${after.join(", ")}`,
  });
  expect(after.filter((element) => !isApart(element))).toEqual(before);
  expect(after.filter(isBar)).toEqual(['header[data-part="site-bar"] sticky']);
  const finePointer = await page.evaluate(
    () => matchMedia("(pointer: fine)").matches,
  );
  expect(after.filter(isRail)).toEqual(
    finePointer ? ['div[data-part="scroll-rail"] fixed'] : [],
  );
});

test("REQ-SCR-03 REQ-A11Y-04 Lenis starts after first content on desktop, leaves with calm mode and returns without it", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "Lenis is desktop only; the phone test is below");
  await page.goto("/", { waitUntil: "domcontentloaded" });
  expect(await lenisWasMade(page), "no Lenis before first content").toBe(false);

  const html = page.locator("html");
  await expect(html).toHaveClass(LENIS_CLASS, { timeout: STORY_TIMEOUT_MS });

  const toggle = calmToggle(page);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await expect(html).not.toHaveClass(LENIS_CLASS);

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await expect(html).toHaveClass(LENIS_CLASS);
});

test("REQ-SCR-03 a touch screen never gets Lenis, calm mode or not", async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, "The desktop test is above");
  await page.goto("/");
  await waitForStory(page);
  // Past first content and the story's own load, with room for a late start.
  await page.waitForTimeout(1_000);
  expect(await hasLenis(page)).toBe(false);

  const toggle = calmToggle(page);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await page.waitForTimeout(1_000);

  expect(await hasLenis(page)).toBe(false);
  expect(await lenisWasMade(page), "no Lenis was ever made").toBe(false);
});

test("REQ-A11Y-03 with reduced motion the field reports no frames, Lenis never starts and every chapter title fades in whole", async ({
  page,
}) => {
  test.setTimeout(ENGINE_TIMEOUT_MS + 60_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await asTier2(page);
  await page.goto("/");

  expect((await waitForField(page)).tier).toBe(2);
  expect(await waitForStory(page), "titles fade, never split").toBe("fade");
  expect(await frameRateEvents(page, QUIET_MS)).toBe(0);
  expect(await page.locator(FIELD).getAttribute("data-fps")).toBeNull();

  // The titles the story reveals: the work, making-of, about and contact
  // chapters'. The field chapter's heading is its label, never revealed.
  const chapters = ["work", "making-of", "about", "contact"] as const;
  expect(
    await page
      .locator("main [data-story-title]")
      .evaluateAll((elements) => elements.map((element) => element.id)),
  ).toEqual(chapters.map((chapter) => `${chapter}-heading`));
  for (const chapter of chapters) {
    await goToChapter(page, chapter);
    const title = page.locator(`#${chapter}-heading`);
    await expect(title).toHaveCSS("opacity", "1");
    // Shown whole: no word split, no label standing in for its text.
    expect(await title.evaluate((element) => element.children.length)).toBe(0);
    expect(await title.getAttribute("aria-label")).toBeNull();
  }
  await expectTitlesShown(page);

  // The toggle shows the OS setting and says why it stays on. Checked last:
  // below 640 px the only Calm switch is the footer's, and a click there
  // before the story starts leaves the page at its end, where the story
  // marks no title to reveal.
  const toggle = calmToggle(page);
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await expect(toggle).toHaveAccessibleDescription(/reduced motion/);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");

  // Changing chapter in calm draws one still, never a running field.
  expect(await frameRateEvents(page, QUIET_MS)).toBe(0);
  expect(await hasLenis(page)).toBe(false);
  expect(await lenisWasMade(page), "no Lenis was ever made").toBe(false);
});

test("REQ-A11Y-04 the calm toggle has a 44 px target, stops the field and is remembered after a reload", async ({
  page,
}) => {
  test.setTimeout(2 * ENGINE_TIMEOUT_MS + 60_000);
  await asTier2(page);
  await page.goto("/");

  // The hero's corner pill from 640 px, in the first screen; the footer's
  // below it, where the hero has none (calmToggle).
  const toggle = calmToggle(page);
  await toggle.scrollIntoViewIfNeeded();
  await expect(toggle).toBeInViewport({ ratio: 1 });
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  const box = await toggle.boundingBox();
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);

  expect((await waitForField(page)).tier).toBe(2);
  await nextFrameRateEvent(page);

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await afterTwoFrames(page);
  expect(await frameRateEvents(page, QUIET_MS), "calm stops the field").toBe(0);
  expect(
    await page.evaluate(() => sessionStorage.getItem("portfolio:calm")),
  ).toBe("on");

  // Remembered for the visit: the same tab, reloaded.
  await page.reload();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  expect((await waitForField(page)).tier).toBe(2);
  expect(
    await frameRateEvents(page, QUIET_MS),
    "the field starts calm after the reload",
  ).toBe(0);

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await nextFrameRateEvent(page);
});

test("REQ-A11Y-05 every chapter carries a scene description the accessibility tree reaches, and the field stays hidden from it", async ({
  page,
}) => {
  test.setTimeout(ENGINE_TIMEOUT_MS + 30_000);
  // Tier 3, so the field's wrapper holds a picture as well as the host.
  await asTier3(page);
  await page.goto("/");
  expect((await waitForField(page)).tier).toBe(3);

  const tree = await page.locator("main").ariaSnapshot();
  for (const chapter of chapterOrder) {
    const section = page.locator(`main > section[data-chapter="${chapter}"]`);
    const scene = section.locator("[data-scene]");
    await expect(scene).toHaveCount(1);
    await expect(scene).toHaveText(story.scenes[chapter]);
    expect(await section.ariaSnapshot(), chapter).toContain(
      story.scenes[chapter],
    );
    expect(tree, chapter).toContain(story.scenes[chapter]);
  }

  const field = page.locator(FIELD);
  await expect(field).toHaveAttribute("aria-hidden", "true");
  await expect(page.locator(STILL)).toHaveCount(1);
  expect(await field.ariaSnapshot()).toBe("");
  expect(
    await field.evaluate(
      (element) =>
        element.querySelectorAll(
          "a, button, input, select, textarea, [tabindex]",
        ).length,
    ),
  ).toBe(0);
});

test("REQ-NAV-01 with the story running, Skip intro reaches the work chapter and See the work reaches /work in one click", async ({
  page,
  isMobile,
}) => {
  await page.goto("/");
  await waitForStory(page);
  if (!isMobile) {
    await expect(page.locator("html")).toHaveClass(LENIS_CLASS, {
      timeout: STORY_TIMEOUT_MS,
    });
  }

  const seeTheWork = page.getByRole("link", {
    name: HERO.primaryAction,
    exact: true,
  });
  const skipIntro = page.getByRole("link", {
    name: HERO.cornerControl,
    exact: true,
  });
  await expect(seeTheWork).toBeInViewport({ ratio: 1 });
  await expect(skipIntro).toBeInViewport({ ratio: 1 });

  // A scroll, not a jump (D-176): the page passes places on its way, and
  // focus goes with it.
  const glide = await scrollDuring(page, () => skipIntro.click());
  expect(
    glide.between,
    `Skip intro scrolled from ${glide.from} to ${glide.to} px through ${glide.between} places`,
  ).toBeGreaterThanOrEqual(GLIDE_PLACES);
  await expect(page).toHaveURL(/#work$/);
  await expect(page.locator("#work")).toBeInViewport();
  await expect(page.locator("#work")).toBeFocused();
  await expect(page.locator(FIELD)).toHaveAttribute("data-chapter", "work", {
    timeout: FIELD_FOLLOW_MS,
  });

  // Once it has landed: a glide cut short is aimed again (the test below).
  await expect
    .poll(() => topOf(page.locator("#work")), { timeout: SKIP_GLIDE_LIMIT_MS })
    .toBeLessThanOrEqual(2);
  await page.waitForTimeout(GLIDE_WATCH_LOOKS_MS);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await expect(page.locator(FIELD)).toHaveAttribute("data-chapter", "hero", {
    timeout: FIELD_FOLLOW_MS,
  });
  await expect(seeTheWork).toBeInViewport({ ratio: 1 });
  await seeTheWork.click();
  await expect(page).toHaveURL(/\/work$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    pages.work.title,
  );
});

/** Two looks of the glide's watch, which ends at the first that finds it landed. */
const GLIDE_WATCH_LOOKS_MS = 500;

/** How far a part's top is from the screen's, either way, in whole px. */
function topOf(part: Locator): Promise<number> {
  return part.evaluate((element) =>
    Math.abs(Math.round(element.getBoundingClientRect().top)),
  );
}

// This near its place a glide counts as landed (motion/scroll-to-section.ts).
const GLIDE_LANDED_PX = 4;

/**
 * Presses Skip intro and writes one scroll the visitor did not make, as the
 * story's measurements write one, once the page is half way down: it ends the
 * glide, Lenis's or the browser's. isLanded says the page had already arrived
 * when its first frame past half way was drawn, so nothing was cut.
 */
function cutSkipGlide(page: Page) {
  return page.evaluate(
    (landedPx) =>
      new Promise<{ from: number; to: number; isLanded: boolean }>(
        (resolve) => {
          const link = document.querySelector<HTMLAnchorElement>(
            'main section[data-chapter="hero"] a[href="#work"]',
          );
          const work = document.getElementById("work");
          if (link === null || work === null) throw new Error("No Skip intro");
          const end = work.getBoundingClientRect().top + window.scrollY;
          link.click();
          const look = () => {
            if (window.scrollY < end / 2) {
              requestAnimationFrame(look);
              return;
            }
            const from = window.scrollY;
            const isLanded = Math.abs(end - from) <= landedPx;
            if (!isLanded) {
              window.scrollTo({ top: from - 60, behavior: "instant" });
            }
            resolve({
              from: Math.round(from),
              to: Math.round(window.scrollY),
              isLanded,
            });
          };
          look();
        },
      ),
    GLIDE_LANDED_PX,
  );
}

test("REQ-NAV-01 REQ-SCR-02 Skip intro reaches the work chapter when something else moves the page during its glide", async ({
  page,
  isMobile,
}, testInfo) => {
  // The field's work can hold the page for longer than a glide takes, and a
  // glide that has landed cannot be cut: the page is then loaded again.
  let cut = { from: 0, to: 0, isLanded: true };
  for (let load = 0; load < 5 && cut.isLanded; load += 1) {
    await page.goto("/");
    await waitForField(page);
    await waitForStory(page);
    if (!isMobile) {
      await expect(page.locator("html")).toHaveClass(LENIS_CLASS, {
        timeout: STORY_TIMEOUT_MS,
      });
    }
    cut = await cutSkipGlide(page);
  }
  const line = `the glide cut at ${cut.from} px, put back to ${cut.to} px`;
  testInfo.annotations.push({ type: "glide", description: line });
  expect(cut.isLanded, "every glide had landed before it was cut").toBe(false);
  await expect
    .poll(() => topOf(page.locator("#work")), {
      timeout: SKIP_GLIDE_LIMIT_MS,
      message: line,
    })
    .toBeLessThanOrEqual(2);
});

test("REQ-NAV-01 REQ-A11Y-04 with calm mode on, Skip intro still reaches the work chapter, in one jump: calm asks for no smooth scroll", async ({
  page,
}) => {
  await page.goto("/");
  await waitForStory(page);
  const toggle = calmToggle(page);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  // Below 640 px the switch is the footer's, and the click scrolled to it.
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  const skipIntro = page.getByRole("link", {
    name: HERO.cornerControl,
    exact: true,
  });
  await expect(skipIntro).toBeInViewport({ ratio: 1 });
  const jump = await scrollDuring(page, () => skipIntro.click());
  expect(
    jump.between,
    `Skip intro in calm went from ${jump.from} to ${jump.to} px through ${jump.between} places`,
  ).toBe(0);
  expect(jump.to).toBeGreaterThan(jump.from);
  await expect(page.locator("#work")).toBeInViewport();
  await expect(page.locator("#work")).toBeFocused();
});

test("REQ-NAV-01 REQ-NAV-02 at 320 by 568, with the bar on one row, See the work and Skip intro show whole on the first screen", async ({
  page,
  isMobile,
}, testInfo) => {
  test.skip(!isMobile, "A 320 px wide screen is a phone's");
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/");
  // The bar's rows depend on the width of its text, final once the fonts are in.
  await page.evaluate(() => document.fonts.ready);

  const seeTheWork = page.getByRole("link", {
    name: HERO.primaryAction,
    exact: true,
  });
  const skipIntro = page.getByRole("link", {
    name: HERO.cornerControl,
    exact: true,
  });
  const span = async (name: string, locator: Locator) => {
    const box = await locator.boundingBox();
    return box === null
      ? `${name} not drawn`
      : `${name} ${Math.round(box.y)} to ${Math.round(box.y + box.height)} px`;
  };
  const line =
    `320 x 568 ${testInfo.project.name}: ` +
    [
      await span("bar", page.getByRole("banner")),
      await span("See the work", seeTheWork),
      await span("Skip intro", skipIntro),
    ].join(", ");
  console.log(line);
  testInfo.annotations.push({ type: "first-screen", description: line });

  expect(await page.evaluate(() => window.scrollY), line).toBe(0);
  // Sound and the palette are 44 px squares here, so the bar keeps one row of
  // 44 px inside py-3, 68 px in all (site-header.tsx).
  const bar = await page.getByRole("banner").boundingBox();
  expect(bar?.height ?? 0, `${line}: the bar keeps one row`).toBeLessThan(80);
  await expect(seeTheWork, line).toBeInViewport({ ratio: 1 });
  await expect(skipIntro, line).toBeInViewport({ ratio: 1 });
});

// One notch of a mouse wheel.
const NOTCH_PX = 100;
// Longer than the glide three notches start: Lenis closes the gap at a rate
// of 6 a second (lerp 0.1) and stops within half a pixel, so 300 px take
// about 1.1 s (lenis 1.3.27, dist/lenis.mjs lines 37 to 39 and 85 to 89).
const AFTER_GLIDE_MS = 1_500;
// Skip intro glides past the hero and the field chapter, about 2,300 px at
// 1280 by 800, which Lenis takes about 1.4 s to cover, longer on a busy
// machine: the page is waited for until it is there (D-180).
const SKIP_GLIDE_LIMIT_MS = 10_000;

/** Whether Lenis animates a scroll now (lenis-smooth on html), and where. */
function glideState(page: Page) {
  return page.evaluate(() => ({
    gliding: document.documentElement.classList.contains("lenis-smooth"),
    scrollY: Math.round(window.scrollY),
  }));
}

test("REQ-NAV-01 REQ-SCR-02 Skip intro clicked and End pressed while a wheel glide runs both take the page where they lead", async ({
  page,
  isMobile,
}, testInfo) => {
  test.skip(isMobile, "Lenis and the mouse wheel are desktop only");
  test.setTimeout(ENGINE_TIMEOUT_MS + 60_000);
  await page.goto("/");
  await waitForStory(page);
  await expect(page.locator("html")).toHaveClass(LENIS_CLASS, {
    timeout: STORY_TIMEOUT_MS,
  });
  // As for the wheel test above: a glide needs frames, which the tier 1
  // probe can hold back.
  await waitForFieldShown(page);
  await page.mouse.move(640, 400);
  const lines: string[] = [];

  // Skip intro, clicked while three quick notches still glide. A click event,
  // not Playwright's click, which waits until the link has kept one box for
  // two frames, that is until the glide has ended.
  const started = Date.now();
  for (let notch = 0; notch < 3; notch += 1) {
    await page.mouse.wheel(0, NOTCH_PX);
  }
  const atClick = await page.evaluate(() => {
    const link = document.querySelector<HTMLAnchorElement>(
      'main section[data-chapter="hero"] a[href="#work"]',
    );
    if (link === null) throw new Error("No Skip intro link");
    const state = {
      gliding: document.documentElement.classList.contains("lenis-smooth"),
      scrollY: Math.round(window.scrollY),
    };
    link.click();
    return state;
  });
  const clickMs = Date.now() - started;
  const work = page.locator('main section[data-chapter="work"]');
  const landedAt = () =>
    work.evaluate((section) => ({
      scrollY: Math.round(window.scrollY),
      top: Math.round(section.getBoundingClientRect().top + window.scrollY),
    }));
  await expect
    .poll(
      async () => {
        const { scrollY, top } = await landedAt();
        return Math.abs(scrollY - top);
      },
      { timeout: SKIP_GLIDE_LIMIT_MS },
    )
    .toBeLessThanOrEqual(2);
  const landed = await landedAt();
  const skipLine =
    `Skip intro clicked ${clickMs} ms after the first notch at ${atClick.scrollY} px, ` +
    `${atClick.gliding ? "mid glide" : "with no glide running"}; at rest ` +
    `scrollY ${landed.scrollY} px, the work chapter's top at ${landed.top} px`;
  lines.push(skipLine);
  expect(atClick.gliding, skipLine).toBe(true);
  await expect(page).toHaveURL(/#work$/);
  expect(Math.abs(landed.scrollY - landed.top), skipLine).toBeLessThanOrEqual(
    2,
  );
  await expect(work, skipLine).toBeInViewport();

  // End, pressed at once after three notches from the top.
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await scrollAtRest(page);
  for (let notch = 0; notch < 3; notch += 1) {
    await page.mouse.wheel(0, NOTCH_PX);
  }
  const atKey = await glideState(page);
  await page.keyboard.press("End");
  await page.waitForTimeout(AFTER_GLIDE_MS);
  const rest = await page.evaluate(() => ({
    scrollY: Math.round(window.scrollY),
    foot: document.documentElement.scrollHeight - window.innerHeight,
  }));
  const endLine =
    `End pressed at ${atKey.scrollY} px, ` +
    `${atKey.gliding ? "mid glide" : "with no glide running"}; ${AFTER_GLIDE_MS} ms later ` +
    `scrollY ${rest.scrollY} px, the foot of the page at ${rest.foot} px`;
  lines.push(endLine);
  expect(atKey.gliding, endLine).toBe(true);
  expect(Math.abs(rest.scrollY - rest.foot), endLine).toBeLessThanOrEqual(1);

  console.log(`glide ${testInfo.project.name}:\n${lines.join("\n")}`);
  testInfo.annotations.push({ type: "glide", description: lines.join("; ") });
});

// A Page Down moves the page by most of the screen the bar leaves it (the
// page's scroll padding): the browser keeps a little of what was there in
// view.
const PAGE_STEP = { least: 0.8, most: 1 } as const;
// At most this many Tab presses from the last full study to the first pass
// card: more than the links between, each short study's link and the
// archive link.
const MOST_TABS_TO_PASSES = 12;

test("REQ-SCR-02 REQ-A11Y-02 REQ-A11Y-04 REQ-NAV-01 REQ-NAV-02 REQ-ENG-09 with Lenis running, Tab runs through the bar in order, keys work the Calm toggle, page natively through the chapters and Tab to every study and every pass card, each in view and whole", async ({
  page,
  isMobile,
}, testInfo) => {
  test.skip(isMobile, "Lenis and a hardware keyboard are desktop only");
  test.setTimeout(ENGINE_TIMEOUT_MS + 60_000);
  await page.goto("/");
  await waitForStory(page);
  const html = page.locator("html");
  await expect(html).toHaveClass(LENIS_CLASS, { timeout: STORY_TIMEOUT_MS });
  // The keys wait until the field is shown and its tier is settled. Pressed
  // before that in a run of 14 parallel browsers, one Page Down's smooth
  // scroll never ended (no scrollend) and the next Page Down did nothing,
  // although no script prevented the key or wrote the scroll position.
  const report = await waitForFieldShown(page);
  const field = page.locator(FIELD);
  const lines: string[] = [`field tier ${report.tier}, ${report.reason}`];

  // The bar in Tab order, from the skip link to Menu, the last stop in the nav
  // named Site controls (REQ-NAV-02), then on through the hero's links to its
  // own Calm switch, the first one on the page.
  const banner = page.getByRole("banner");
  const hero = page.locator('main section[data-chapter="hero"]');
  const toggle = hero.getByRole("switch", { name: "Calm mode", exact: true });
  for (const stop of [
    page.getByRole("link", { name: "Skip to content", exact: true }),
    banner.getByRole("link", { name: "T7SEN, home", exact: true }),
    soundToggle(page),
    paletteButton(page),
    menuButton(page),
    hero.getByRole("link", { name: HERO.primaryAction, exact: true }),
    hero.getByRole("link", { name: HERO.secondaryAction, exact: true }),
    hero.getByRole("link", { name: HERO.cornerControl, exact: true }),
    toggle,
  ]) {
    await page.keyboard.press("Tab");
    await expect(stop).toBeFocused();
  }

  // Enter turns calm on and Space turns it off again; neither moves the page.
  await page.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await expect(html).not.toHaveClass(LENIS_CLASS);
  await page.keyboard.press("Space");
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await expect(toggle).toBeFocused();
  await expect(html).toHaveClass(LENIS_CLASS);
  expect(
    await page.evaluate(() => window.scrollY),
    "the toggle's keys scroll nothing",
  ).toBe(0);

  // Page Down, with focus still on the toggle, moves the page by most of a
  // viewport each time, and the field's wrapper follows the chapter at the
  // middle of the viewport, on to the work chapter.
  await recordLenisClasses(page);
  const view = await page.evaluate(
    () =>
      window.innerHeight -
      Number.parseFloat(
        getComputedStyle(document.documentElement).scrollPaddingBlockStart,
      ),
  );
  const visited: string[] = [await chapterInLayout(page)];
  for (let press = 1; press <= 10 && visited.at(-1) !== "work"; press += 1) {
    const before = await page.evaluate(() => window.scrollY);
    await page.keyboard.press("PageDown");
    const after = (await scrollAtRest(page, { from: before })).at(-1) ?? before;
    const chapter = await chapterInLayout(page);
    const line =
      `Page Down ${press}: ${before} to ${after} px, ${after - before} px or ` +
      `${(((after - before) / view) * 100).toFixed(1)}% of the ${view} px under the bar, chapter ${chapter}`;
    lines.push(line);
    expect(after - before, line).toBeGreaterThanOrEqual(PAGE_STEP.least * view);
    expect(after - before, line).toBeLessThanOrEqual(PAGE_STEP.most * view);
    await expect(field, line).toHaveAttribute("data-chapter", chapter, {
      timeout: FIELD_FOLLOW_MS,
    });
    if (chapter !== visited.at(-1)) visited.push(chapter);
  }
  expect(visited).toEqual(
    chapterOrder.slice(0, chapterOrder.indexOf("work") + 1),
  );

  // End reaches the foot of the page and the contact chapter.
  const beforeEnd = await page.evaluate(() => window.scrollY);
  await page.keyboard.press("End");
  const end =
    (await scrollAtRest(page, { from: beforeEnd })).at(-1) ?? beforeEnd;
  const foot = await page.evaluate(
    () => document.documentElement.scrollHeight - window.innerHeight,
  );
  const endLine = `End: ${beforeEnd} to ${end} px, the foot of the page at ${foot} px`;
  lines.push(endLine);
  expect(Math.abs(end - foot), endLine).toBeLessThanOrEqual(1);
  await expect(field).toHaveAttribute("data-chapter", "contact", {
    timeout: FIELD_FOLLOW_MS,
  });

  // Lenis lived through every key and took each key's scroll as a native one
  // (lenis-scrolling); it never animated one itself (lenis-smooth).
  expect(await hasLenis(page)).toBe(true);
  const classes = await readLenisClasses(page);
  lines.push(
    `Lenis classes on html while the keys scrolled: ${classes.join(", ")}`,
  );
  expect(classes).toContain("lenis-scrolling");
  expect(classes).not.toContain("lenis-smooth");

  // From the switch, Tab goes on into the page: the work chapter's boxed
  // index link, then each full study's row in order: its case study link,
  // then its second link where the row has a live one. Each stop is scrolled
  // into view as it takes focus and shows whole, and the field's wrapper
  // follows the scroll.
  const work = page.locator('main section[data-chapter="work"]');
  const stops = [
    {
      name: pages.home.work.index.label,
      link: work.getByRole("link", {
        name: new RegExp(`^${pages.home.work.index.label}`),
      }),
    },
    ...fullStudies.flatMap((study, step) => {
      const row = page.locator(`main [data-work-step="${step}"]`);
      const second = study.listing.secondary;
      return [
        {
          name: `${study.title}: ${pages.home.work.readFull}`,
          link: row.getByRole("link", {
            // The project's name follows, for screen readers.
            name: new RegExp(`^${pages.home.work.readFull}\\W+${study.title}$`),
          }),
        },
        ...(second === undefined || isMarker(second.href)
          ? []
          : [
              {
                name: `${study.title}: ${second.label}`,
                link: row.getByRole("link", {
                  name: second.label,
                  exact: true,
                }),
              },
            ]),
      ];
    }),
  ];
  for (const { name, link } of stops) {
    await page.keyboard.press("Tab");
    await expect(link, name).toBeFocused();
    await scrollAtRest(page, { quietMs: 300 });
    const focus = await focusedView(page);
    const chapter = await chapterInLayout(page);
    const line =
      `Tab to ${name}: box ${Math.round(focus.top)} to ${Math.round(focus.bottom)} px ` +
      `of the ${focus.viewHeight} px viewport at scroll ${focus.scrollY}, chapter ${chapter}`;
    lines.push(line);
    expect(focus.top, line).toBeGreaterThanOrEqual(0);
    expect(focus.bottom, line).toBeLessThanOrEqual(focus.viewHeight);
    expect(focus.left, line).toBeGreaterThanOrEqual(0);
    expect(focus.right, line).toBeLessThanOrEqual(focus.viewWidth);
    expect(focus.hiddenParts, line).toEqual([]);
    await expect(field, line).toHaveAttribute("data-chapter", chapter, {
      timeout: FIELD_FOLLOW_MS,
    });
  }

  // The work title the keys passed on the way is whole too.
  await expect
    .poll(
      async () =>
        (await hiddenTitleParts(page)).filter((part) =>
          part.startsWith("work-heading:"),
        ),
      { timeout: 5_000 },
    )
    .toEqual([]);

  // On past the short studies and the archive link, Tab reaches the
  // making-of's five strips in order, then the five names beside them. Each
  // is whole on the screen with the focus on it, and the field's wrapper is
  // in the making-of (REQ-ENG-09).
  const making = page.locator('main section[data-chapter="making-of"]');
  const passStops = PASSES.flatMap((pass) => [
    {
      name: `the ${pass} strip`,
      button: making.locator(`[data-pass-strip="${pass}"]`).getByRole("button"),
    },
  ]).concat(
    PASSES.map((pass) => ({
      name: `the ${pass} name`,
      button: making.locator(`[data-pass-name="${pass}"]`),
    })),
  );
  const first = passStops[0]?.button;
  const isOnFirstStrip = () =>
    first?.evaluate((button) => button === document.activeElement);
  const between: string[] = [];
  for (
    let press = 0;
    press < MOST_TABS_TO_PASSES && !(await isOnFirstStrip());
    press += 1
  ) {
    await page.keyboard.press("Tab");
    between.push(
      await page.evaluate(() =>
        (document.activeElement?.textContent ?? "").trim().slice(0, 40),
      ),
    );
  }
  lines.push(`Tab on from the studies through: ${between.join(" | ")}`);
  for (const [index, { name, button }] of passStops.entries()) {
    if (index > 0) await page.keyboard.press("Tab");
    await expect(button, `Tab to ${name}`).toBeFocused();
    await scrollAtRest(page, { quietMs: 300 });
    const focus = await focusedView(page);
    const chapter = await chapterInLayout(page);
    const line =
      `Tab to ${name}: box ${Math.round(focus.left)} to ${Math.round(focus.right)} px across, ` +
      `${Math.round(focus.top)} to ${Math.round(focus.bottom)} px down the ${focus.viewWidth} by ${focus.viewHeight} px viewport ` +
      `at scroll ${focus.scrollY}, chapter ${chapter}`;
    lines.push(line);
    expect(focus.top, line).toBeGreaterThanOrEqual(0);
    expect(focus.bottom, line).toBeLessThanOrEqual(focus.viewHeight);
    expect(focus.left, line).toBeGreaterThanOrEqual(0);
    expect(focus.right, line).toBeLessThanOrEqual(focus.viewWidth);
    expect(chapter, line).toBe("making-of");
    await expect(field, line).toHaveAttribute("data-chapter", "making-of", {
      timeout: FIELD_FOLLOW_MS,
    });
  }

  console.log(`keyboard ${testInfo.project.name}:\n${lines.join("\n")}`);
  testInfo.annotations.push({
    type: "keyboard",
    description: lines.join("; "),
  });
});

/** Visits every chapter after the hero in order and returns the writes. */
async function runThroughChapters(page: Page): Promise<string[]> {
  await recordChapterWrites(page);
  for (const chapter of chapterOrder.slice(1)) {
    await goToChapter(page, chapter);
  }
  // Room for a second driver's late, conflicting write.
  await page.waitForTimeout(500);
  return readChapterWrites(page);
}

test("REQ-SCR-04 after / to /work and back, one story drives the field and nothing of it is left on /work", async ({
  page,
  isMobile,
}) => {
  await page.goto("/");
  expect(await waitForStory(page), "the title is split").toBe("split");
  const workTitle = page.locator("#work-heading");
  const splitParts = () =>
    workTitle.evaluate((element) => element.querySelectorAll("*").length);
  const firstParts = await splitParts();
  expect(firstParts).toBeGreaterThan(0);

  // One write per chapter change, in story order.
  const later = chapterOrder.slice(1);
  expect(await runThroughChapters(page)).toEqual(later);
  await goToChapter(page, "hero", 0);

  await goThroughMenu(page, MENU_WORK);
  await page.waitForURL("**/work");
  await expect(page.locator(FIELD)).toBeHidden();

  // Nothing on /work moves the field's chapter or carries a story's marks.
  await recordChapterWrites(page);
  await page.evaluate(() =>
    window.scrollTo({
      top: document.documentElement.scrollHeight,
      behavior: "instant",
    }),
  );
  await page.waitForTimeout(800);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.waitForTimeout(800);
  expect(await readChapterWrites(page), "chapter writes on /work").toEqual([]);
  expect(
    await page.locator("main [data-story-title], main [data-chapter]").count(),
  ).toBe(0);
  // A story leaves a style that holds something. React clears the
  // view transition name it gave the page's content during the move and
  // leaves its style attribute empty (REQ-MOT-01), which is no mark.
  expect(
    await page.locator('main [style]:not([style=""])').count(),
    "inline styles",
  ).toBe(0);
  // The site-wide smooth scroll stays on desktop, and only there.
  expect(await hasLenis(page)).toBe(!isMobile);

  await page.getByRole("link", { name: "T7SEN, home" }).click();
  await page.waitForURL((url) => url.pathname === "/");
  expect(await waitForStory(page), "the title is split").toBe("split");
  expect(await splitParts(), "the title is split once, not twice").toBe(
    firstParts,
  );
  expect(await runThroughChapters(page)).toEqual(later);
});

/** The constellation's name on the screen, and the page's words under it. */
type SkyName = { name: string; over: string[] };

/** The sky's name label once its fade has ended, or null while it is hidden. */
async function skyName(page: Page): Promise<SkyName | null> {
  // The names' ease and the label's fade.
  await page.waitForTimeout(1_200);
  return page.evaluate(() => {
    const label = document.querySelector<HTMLElement>(
      '[data-part="sky-label"]',
    );
    if (label === null) throw new Error("The contact chapter has no sky label");
    if (Number(getComputedStyle(label).opacity) < 0.1) return null;
    const box = label.getBoundingClientRect();
    const over: string[] = [];
    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT,
    );
    const range = document.createRange();
    while (walker.nextNode()) {
      const text = walker.currentNode;
      const parent = text.parentElement;
      if (
        parent === null ||
        !text.textContent?.trim() ||
        label.contains(parent) ||
        parent.closest("[data-scene], .sr-only, script, style") !== null ||
        !parent.checkVisibility({ opacityProperty: true })
      ) {
        continue;
      }
      range.selectNodeContents(text);
      for (const line of range.getClientRects()) {
        const across =
          Math.min(box.right, line.right) - Math.max(box.left, line.left);
        const down =
          Math.min(box.bottom, line.bottom) - Math.max(box.top, line.top);
        // A line's box reaches a few px past its letters.
        if (across > 4 && down > 4) {
          over.push(text.textContent.trim().slice(0, 40));
          break;
        }
      }
    }
    return { name: label.firstElementChild?.textContent ?? "", over };
  });
}

// The sky on tier 3, where the page alone draws the names, with the clock
// held so the same constellations are up in every run.
test("REQ-SCR-08 on the contact chapter a constellation the pointer settles on, or a finger taps, shows its name on its own stars, a message long enough shows the one it traces, and no name lies over the page's words", async ({
  page,
}, testInfo) => {
  const isPhone = testInfo.project.name === "phone";
  const at = SKY_TIME;
  await page.clock.setFixedTime(at);
  await asTier3(page);
  await page.goto("/");
  await waitForStory(page);
  const heading = page.locator("#contact-heading");
  const message = page
    .locator("#contact")
    .getByRole("textbox", { name: contactFormCopy.fields.message.label });
  const sky = maths.prepareSky(
    {
      stars: catalogue.SKY_STARS,
      segments: catalogue.SKY_SEGMENTS,
      constellations: catalogue.SKY_CONSTELLATIONS,
    },
    at.getTime(),
  );
  const seen: string[] = [];
  const covered: string[] = [];
  const traced: string[] = [];
  const note = (what: string, found: SkyName | null) => {
    if (found === null) return;
    seen.push(`${what}: ${found.name}`);
    if (found.over.length > 0) {
      covered.push(`${what}: ${found.name} over ${found.over.join(" / ")}`);
    }
  };

  for (const words of [0, 40]) {
    await message.fill(Array.from({ length: words }, () => "word").join(" "));
    await message.blur();
    for (const down of words > 0 ? TRACE_PLACES : SKY_PLACES) {
      await heading.evaluate(
        (element, down) =>
          window.scrollTo({
            top: element.getBoundingClientRect().top + window.scrollY - down,
            behavior: "instant",
          }),
        down,
      );
      await expect(page.locator(FIELD)).toHaveAttribute(
        "data-chapter",
        "contact",
        { timeout: FIELD_FOLLOW_MS },
      );
      if (words > 0) {
        const found = await skyName(page);
        note(`${words} words, the title ${down} px down`, found);
        if (found !== null) traced.push(found.name);
        continue;
      }
      const size = await page.evaluate(() => ({
        width: document.documentElement.clientWidth,
        height: window.innerHeight,
      }));
      const placed = maths.placeSky(
        sky,
        at.getTime(),
        maths.skyFrame(size.width, size.height),
        { turn: 0, tilt: 0 },
        maths.createPlaced(sky.count),
      );
      for (const { index, x, y } of maths.constellationsInView(sky, placed)) {
        const isSky = await page.evaluate(
          ([x, y]) =>
            document
              .elementFromPoint(x, y)
              ?.closest(
                "a, button, input, textarea, select, label, [data-stage]",
              ) === null,
          [x, y] as const,
        );
        if (!isSky) continue;
        if (isPhone) await page.touchscreen.tap(x, y);
        else await page.mouse.move(x, y);
        const found = await skyName(page);
        const name =
          constellationNames[catalogue.SKY_CONSTELLATIONS[index] ?? ""];
        note(`${name}, the title ${down} px down`, found);
        if (found !== null) expect(found.name).toBe(name);
      }
      if (!isPhone) await page.mouse.move(1, 1);
    }
  }
  const log = seen.join("\n");
  await testInfo.attach("sky names", { body: log, contentType: "text/plain" });
  expect(covered, log).toEqual([]);
  expect(
    seen.length - traced.length,
    "names the pointer finds",
  ).toBeGreaterThan(0);
  expect(traced.length, `traced: ${log}`).toBeGreaterThan(0);
});

test("REQ-NAV-06 Back to the home page from a study or the privacy page goes to the place it was left at, with the chapter in the address", async ({
  page,
}) => {
  await asTier3(page);
  await page.goto("/");
  await waitForStory(page);
  const place = () => page.evaluate(() => Math.round(window.scrollY));
  for (const [link, chapter] of [
    [page.locator('main a[href="/work/coup-online"]').first(), "work"],
    [page.locator('footer a[href="/privacy"]'), "contact"],
  ] as const) {
    await link.evaluate((element) =>
      element.scrollIntoView({ block: "center", behavior: "instant" }),
    );
    // The chapter in the address is what a browser may go to instead.
    const address = new RegExp(`/#${chapter}$`);
    await expect(page).toHaveURL(address);
    const left = (await scrollAtRest(page)).at(-1) ?? 0;
    await link.click();
    await expect(page).not.toHaveURL(address);
    await expect(page.locator("main [data-chapter]")).toHaveCount(0);
    // A visitor reads before going back, and the browser settles on where
    // that takes them meanwhile.
    await page.waitForTimeout(1_500);
    await page.goBack();
    await expect(page).toHaveURL(address);
    await expect(page.locator("main [data-chapter]").first()).toBeAttached();
    await expect
      .poll(place, { message: `back at ${left} px, where it was left` })
      .toBe(Math.round(left));
    await page.waitForTimeout(QUIET_MS);
    expect(await place(), "and it stays there").toBe(Math.round(left));
  }
});

test("REQ-A11Y-01 / has zero axe violations with the story running, at the top and after every chapter has been visited", async ({
  page,
}) => {
  test.setTimeout(ENGINE_TIMEOUT_MS + 60_000);
  await asTier2(page);
  await page.goto("/");
  await waitForFieldShown(page);
  await waitForStory(page);
  await expectNoAxeViolations(page);

  for (const chapter of chapterOrder) {
    await goToChapter(page, chapter, showAt(chapter));
  }
  await expectTitlesShown(page);
  await expectNoAxeViolations(page);
});
