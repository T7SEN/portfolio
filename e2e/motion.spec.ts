import { expect, test, type Locator, type Page } from "@playwright/test";

import { fullStudies, studies, studyHref } from "../src/content";
import type { StudySlug } from "../src/content/types";
import { interceptAnalytics } from "./support/analytics";
import { expectNoAxeViolations } from "./support/axe";
import { stubTurnstile } from "./support/contact";
import { menuCopy } from "../src/content/menu";
import {
  openMenu,
  transitionsDone,
  waitForHandlers,
  waitForHydration,
  withSoundHintSeen,
} from "./support/interface";
import { withCalmKey, withoutLoader } from "./support/loader";
import {
  isStill,
  moveBy,
  namesNow,
  readShifts,
  recordMoves,
  routerHasFetched,
  scrollThrough,
  translateX,
  watchShifts,
  type MotionWindow,
  type MoveRecord,
} from "./support/motion";
import { quietServices } from "./support/quiet";
import { ROUTES } from "./support/routes";
import { waitForStory } from "./support/story";
import {
  asTier3,
  ENGINE_TIMEOUT_MS,
  waitForField,
  waitForFieldShown,
} from "./support/tiers";

// The site's motion in the gate's two browsers, 1280 and 375 px: the page moves
// (REQ-MOT-01), the study opening's types (REQ-MOT-02), hover (REQ-MOT-04),
// the reveals (REQ-MOT-05) and the count up (REQ-MOT-06), with what calm
// mode and reduced motion leave of them (REQ-A11Y-03, REQ-A11Y-04). The
// field's carry itself is headed (e2e/headed/carry.spec.ts). Every tab
// opens "/" with no loader cover (withoutLoader), counts as a visitor who
// has answered the analytics card and seen the sound hint, but in the last
// group, which shows the card, and records each view transition React starts
// (recordMoves).

const BRAND = "T7SEN, home";
const GROUPING = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });

/** The whole numbers a page counts up, as the page writes them. */
function wholesOn(path: string): string[] {
  if (path === "/") {
    return fullStudies.flatMap(({ listing }) =>
      listing.metrics.flatMap(({ whole }) =>
        whole === undefined ? [] : [GROUPING.format(whole)],
      ),
    );
  }
  const study = fullStudies.find(({ slug }) => studyHref(slug) === path);
  return (study?.results ?? []).flatMap(({ whole }) =>
    whole === undefined ? [] : [GROUPING.format(whole)],
  );
}

function tableLink(page: Page, slug: StudySlug): Locator {
  return page.locator(`main a[href="${studyHref(slug)}"]`).first();
}

function footerLink(page: Page, name: string): Locator {
  return page.locator("footer").getByRole("link", { name, exact: true });
}

function brandLink(page: Page): Locator {
  return page.getByRole("link", { name: BRAND, exact: true });
}

/**
 * Presses a link as a reader does: scrolled to first, then pressed once the
 * router has fetched the page it leads to (routerHasFetched).
 */
async function press(link: Locator): Promise<void> {
  await link.scrollIntoViewIfNeeded();
  const href = await link.getAttribute("href");
  if (href?.startsWith("/") === true) {
    await routerHasFetched(link.page(), new URL(href, "http://site").pathname);
  }
  await waitForHandlers(link);
  await link.click();
}

// Chromium gives React's update of the page 4 s, then drops the move's
// animation and shows the new page as it is. Seen only with many browsers
// sharing this machine's CPU, never alone.
const UPDATE_TIMEOUT = /^TimeoutError: .*timeout in DOM update/;

/**
 * The one move a step made, and that it ran whole with no name held twice.
 * A check whose subject is the page arrived at, not the move's animation,
 * passes allowTimeout: a move Chromium dropped for its update's time is
 * noted and the check goes on, since the page still changed.
 */
function expectCleanMove(
  moves: readonly MoveRecord[],
  step: string,
  { allowTimeout = false } = {},
) {
  expect(moves.length, `${step}: one view transition`).toBe(1);
  const move = moves[0];
  if (move === undefined) throw new Error(`${step}: no move`);
  expect(move.oldDuplicates, `${step}: names on the page left`).toEqual([]);
  expect(move.newDuplicates, `${step}: names on the page arrived at`).toEqual(
    [],
  );
  if (allowTimeout && move.error !== null && UPDATE_TIMEOUT.test(move.error)) {
    test.info().annotations.push({
      type: "dropped move",
      description: `${step}: ${move.error}`,
    });
    console.log(`motion ${step}: ${move.error}`);
    return move;
  }
  expect(move.error, `${step}: no error`).toBeNull();
  expect(move.ready, `${step}: its pictures were made`).toBe("resolved");
  expect(move.finished, `${step}: it ran to its end`).toBe("resolved");
  return move;
}

// The page slide's numbers (globals.css, D-206): 60 px over 0.4 s, the old
// page fading out in 0.15 s, then the new one in over 0.21 s.
const SLIDE_PX = 60;
const SLIDE_MS = 400;
const FADE_OUT_MS = 150;
const FADE_IN_MS = 210;

/**
 * Both page pictures slide 60 px the same way, the new one from the inline
 * end going forward and from the start going back, with their fades in turn.
 */
function expectSlide(move: MoveRecord, step: string, { rtl = false } = {}) {
  const forward = move.types.includes("nav-forward");
  const sign = forward === rtl ? -1 : 1;
  const pages = (side: "old" | "new") =>
    move.slideStart.filter(({ pseudo }) =>
      pseudo.startsWith(`::view-transition-${side}(`),
    );
  expect(pages("new").length, `${step}: the new page slides`).toBeGreaterThan(
    0,
  );
  expect(pages("old").length, `${step}: the old page slides`).toBeGreaterThan(
    0,
  );
  // Read on the first frame drawn, a moment into the slide at most.
  for (const { pseudo, translate } of pages("new")) {
    const x = translateX(translate) * sign;
    expect(x, `${step}: ${pseudo} starts`).toBeGreaterThan(SLIDE_PX / 2);
    expect(x, `${step}: ${pseudo} starts`).toBeLessThanOrEqual(SLIDE_PX);
  }
  for (const { pseudo } of pages("old")) {
    const went = (move.samples[pseudo]?.translate ?? []).map(
      (translate) => translateX(translate) * sign,
    );
    expect(
      Math.max(...went),
      `${step}: ${pseudo} goes the same way`,
    ).toBeLessThanOrEqual(0);
    expect(Math.min(...went), `${step}: ${pseudo} moves`).toBeLessThan(0);
    expect(
      Math.min(...went),
      `${step}: ${pseudo} goes no further`,
    ).toBeGreaterThanOrEqual(-SLIDE_PX);
  }
  for (const { pseudo, name, duration, delay } of move.animations) {
    if (name === "vt-slide") {
      expect(duration, `${step}: ${pseudo} slide`).toBe(SLIDE_MS);
    } else if (name === "vt-fade") {
      const leaving = pseudo.startsWith("::view-transition-old(");
      expect(duration, `${step}: ${pseudo} fade`).toBe(
        leaving ? FADE_OUT_MS : FADE_IN_MS,
      );
      expect(delay, `${step}: ${pseudo} fade's wait`).toBe(
        leaving ? 0 : FADE_OUT_MS,
      );
    }
  }
}

function groupsOf(move: MoveRecord): string[] {
  return [
    ...new Set(
      move.animations.flatMap(({ pseudo }) => {
        const name = /^::view-transition-group\((.+)\)$/.exec(pseudo)?.[1];
        return name === undefined ? [] : [name];
      }),
    ),
  ];
}

/**
 * Nothing in the move's pictures slides, scales, turns or blurs: each page
 * picture only fades, and a group keeps one place and one size throughout.
 */
function expectFadeOnly(move: MoveRecord, step: string) {
  expect(move.frames, `${step}: frames sampled`).toBeGreaterThan(1);
  for (const [pseudo, sample] of Object.entries(move.samples)) {
    if (pseudo.startsWith("::view-transition-group(")) {
      expect(
        sample.transform.length,
        `${step}: ${pseudo} keeps its place`,
      ).toBe(1);
      expect(sample.width.length, `${step}: ${pseudo} keeps its width`).toBe(1);
      expect(sample.height.length, `${step}: ${pseudo} keeps its height`).toBe(
        1,
      );
      continue;
    }
    expect(sample.translate, `${step}: ${pseudo} translate`).toEqual(["none"]);
    expect(sample.scale, `${step}: ${pseudo} scale`).toEqual(["none"]);
    expect(sample.filter, `${step}: ${pseudo} filter`).toEqual(["none"]);
    expect(
      sample.transform.every(isStill),
      `${step}: ${pseudo} transform ${sample.transform.join(", ")}`,
    ).toBe(true);
  }
  // The page pictures take the calm fade: 0.2 s out, 0.25 s in after 0.05 s.
  const pages = move.animations.filter(
    ({ pseudo }) =>
      /^::view-transition-(old|new)\(/.test(pseudo) &&
      !pseudo.endsWith("(root)"),
  );
  expect(pages.length, `${step}: the pages fade`).toBeGreaterThan(0);
  for (const { pseudo, name, duration, delay } of pages) {
    expect(name, `${step}: ${pseudo}`).toBe("vt-calm");
    const leaving = pseudo.startsWith("::view-transition-old(");
    expect(duration, `${step}: ${pseudo} duration`).toBe(leaving ? 200 : 250);
    expect(delay, `${step}: ${pseudo} delay`).toBe(leaving ? 0 : 50);
  }
}

test.describe("with the analytics card answered", () => {
  test.beforeEach(async ({ context }) => {
    await withoutLoader(context);
    await quietServices(context);
    await withSoundHintSeen(context);
    await recordMoves(context);
  });

  test.describe("without JavaScript", () => {
    test.use({ javaScriptEnabled: false });

    for (const route of ROUTES) {
      test(`REQ-MOT-05 REQ-MOT-06 REQ-CNT-01 ${route.path} shows every word with scripts off: no reveal holds a block or a title back and every whole number reads in full`, async ({
        page,
      }) => {
        await page.goto(route.path);
        const found = await page.locator("body").evaluate((body) => {
          const main = body.querySelector("main");
          const opacityOf = (element: Element | null) => {
            let opacity = 1;
            for (let at = element; at !== null; at = at.parentElement) {
              opacity *= Number(getComputedStyle(at).opacity);
            }
            return opacity;
          };
          const moved = (element: Element) => {
            const style = getComputedStyle(element);
            return (
              (style.transform !== "none" &&
                style.transform !== "matrix(1, 0, 0, 1, 0, 0)") ||
              (style.translate !== "none" && style.translate !== "0px")
            );
          };
          const describe = (element: Element) =>
            `${element.tagName.toLowerCase()} "${(element.textContent ?? "").trim().slice(0, 40)}"`;
          // Put away by its own markup: a copy for another width, the form's
          // fields and their heading, which need scripts, the hidden attribute.
          const hiddenOnPurpose = (element: Element) => {
            if (["STYLE", "SCRIPT"].includes(element.tagName)) return true;
            for (
              let at: Element | null = element;
              at !== null;
              at = at.parentElement
            ) {
              if (getComputedStyle(at).display !== "none") continue;
              if (
                at.matches(
                  "[hidden], [data-contact-heading], [data-contact-fields]",
                )
              )
                return true;
              if ([...at.classList].some((name) => /(^|:)hidden$/.test(name)))
                return true;
            }
            return false;
          };
          // Every element that shows words of its own, outside what is
          // meant for screen readers only or hidden from them.
          const held: string[] = [];
          const undrawn: string[] = [];
          for (const element of Array.from(main?.querySelectorAll("*") ?? [])) {
            const words = Array.from(element.childNodes).some(
              (node) =>
                node.nodeType === Node.TEXT_NODE &&
                (node.textContent ?? "").trim() !== "",
            );
            if (!words) continue;
            if (element.getClientRects().length === 0) {
              if (!hiddenOnPurpose(element)) undrawn.push(describe(element));
              continue;
            }
            if (element.closest('[aria-hidden="true"], .sr-only')) continue;
            if (getComputedStyle(element).visibility !== "visible") {
              held.push(`${describe(element)} hidden`);
              continue;
            }
            const opacity = opacityOf(element);
            if (opacity < 0.5) held.push(`${describe(element)} at ${opacity}`);
          }
          const blocks = Array.from(
            main?.querySelectorAll("[data-reveal], h2") ?? [],
          ).filter((element) => element.getClientRects().length > 0);
          return {
            mode: main?.getAttribute("data-reveals") ?? null,
            waiting: body.querySelectorAll("[data-reveal-waiting]").length,
            held,
            undrawn,
            blocks: blocks.length,
            dimmed: blocks
              .filter((element) => opacityOf(element) < 1 || moved(element))
              .map(describe),
            counts: Array.from(body.querySelectorAll("[data-count-up]")).map(
              (element) => ({
                heard: element.querySelector(".sr-only")?.textContent ?? null,
                shown:
                  element.querySelector('[data-part="digits"]')?.textContent ??
                  null,
              }),
            ),
          };
        });

        expect(found.mode, "no reveals ran").toBeNull();
        expect(found.waiting, "nothing waits to be revealed").toBe(0);
        expect(found.dimmed, "titles and blocks as they are").toEqual([]);
        expect(found.held, "words faded out or hidden").toEqual([]);
        test.info().annotations.push({
          type: "undrawn",
          description: `${route.path}: ${found.undrawn.join(", ")}`,
        });
        expect(found.undrawn, "words with no box").toEqual([]);
        const wholes = wholesOn(route.path);
        expect(
          found.counts.map(({ heard }) => heard),
          "the whole numbers heard",
        ).toEqual(wholes);
        expect(
          found.counts.map(({ shown }) => shown),
          "the whole numbers shown",
        ).toEqual(wholes);
      });
    }
  });

  test("REQ-MOT-07 a move begun in the menu shows the live page through it, the open menu on screen on every frame, as no picture is drawn over it", async ({
    page,
  }) => {
    await page.goto("/about");
    const dialog = await openMenu(page);
    await page.evaluate(() => {
      type Frame = { types: string[]; root: string; menu: string };
      const frames: Frame[] = [];
      (window as unknown as { menuMoveFrames: Frame[] }).menuMoveFrames =
        frames;
      const root = document.documentElement;
      const tick = () => {
        if (root.matches(":active-view-transition")) {
          const menu =
            document.querySelector<HTMLElement>('[data-part="menu"]');
          frames.push({
            types: [...(document.activeViewTransition?.types ?? [])],
            // React hides the root's picture when nothing of the page
            // animates, so the live page shows through.
            root: getComputedStyle(root, "::view-transition-group(root)")
              .opacity,
            menu:
              menu === null || !menu.checkVisibility()
                ? "gone"
                : getComputedStyle(menu).opacity,
          });
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    const work = menuCopy.pages.find((link) => link.href === "/work");
    if (work === undefined) throw new Error("The menu has no link to /work");
    await dialog
      .getByRole("navigation", { name: menuCopy.pagesName, exact: true })
      .getByRole("link", { name: work.label, exact: true })
      .click();
    await page.waitForURL((url) => url.pathname === "/work");
    await expect(dialog).toBeHidden();
    const frames = await page.evaluate(
      () =>
        (
          window as unknown as {
            menuMoveFrames: { types: string[]; root: string; menu: string }[];
          }
        ).menuMoveFrames,
    );
    const menuFrames = frames.filter((frame) => frame.types.includes("menu"));
    expect(menuFrames.length, "frames of the menu's move").toBeGreaterThan(0);
    for (const frame of menuFrames) {
      expect(frame).toMatchObject({ root: "0", menu: "1" });
    }
  });

  test("REQ-MOT-01 REQ-MOT-02 every move carries its direction and the study's types, with no view transition name held twice on either side, and the new page slides in from the inline end going forward and from the start going back", async ({
    page,
    isMobile,
  }) => {
    test.setTimeout(ENGINE_TIMEOUT_MS + 150_000);
    await page.goto("/work");
    await waitForHydration(page);
    expect((await namesNow(page)).duplicates, "/work at rest").toEqual([]);

    const opened = expectCleanMove(
      await moveBy(
        page,
        () => press(tableLink(page, "coup-online")),
        "/work/coup-online",
      ),
      "/work to Coup Online",
    );
    expect(opened.types).toEqual(["nav-forward", "open-coup-online"]);
    expectSlide(opened, "/work to Coup Online");
    if (!isMobile) {
      // Both ends of the title are on the first screen at 1280 px.
      expect(groupsOf(opened), "the title morphs").toContain(
        "study-title-coup-online",
      );
    }

    const closed = expectCleanMove(
      await moveBy(
        page,
        () => press(page.locator('main a[href="/work"]').first()),
        "/work",
      ),
      "Coup Online back to /work",
    );
    expect(closed.types).toEqual(["nav-back", "close-coup-online"]);
    expectSlide(closed, "Coup Online back to /work");

    const steps = [
      {
        name: "/work to /about",
        link: footerLink(page, "About"),
        path: "/about",
        types: ["nav-forward"],
      },
      {
        name: "/about to /contact",
        link: footerLink(page, "Contact"),
        path: "/contact",
        types: ["nav-forward"],
      },
      {
        name: "/contact home",
        link: brandLink(page),
        path: "/",
        types: ["nav-back"],
      },
    ];
    for (const step of steps) {
      const move = expectCleanMove(
        await moveBy(page, () => press(step.link), step.path),
        step.name,
      );
      expect(move.types, step.name).toEqual(step.types);
      expectSlide(move, step.name);
    }

    // From a home row: the field re-forms the study where it has drawn a
    // live tier, so neither the title nor the frame morphs; else the morph.
    const { tier } = await waitForField(page);
    const row = page
      .locator('article[aria-labelledby="study-coup-online"]')
      .locator(`a[href="${studyHref("coup-online")}"]`);
    await row.scrollIntoViewIfNeeded();
    await page.waitForTimeout(800);
    const fromRow = expectCleanMove(
      await moveBy(page, () => press(row), "/work/coup-online"),
      "a home row to Coup Online",
    );
    const live = tier === 1 || tier === 2;
    expect(fromRow.types).toEqual([
      "nav-forward",
      live ? "reform-coup-online" : "open-coup-online",
    ]);
    expectSlide(fromRow, "a home row to Coup Online");
    if (live) {
      expect(
        groupsOf(fromRow).filter((name) => name.startsWith("study-")),
        "a re-form morphs nothing",
      ).toEqual([]);
    }

    // The browser's own back and forward change the page at once: React
    // starts no view transition for them (D-207).
    const before = await page.evaluate(
      () => (window as MotionWindow).__motion?.moves.length,
    );
    await page.goBack();
    await page.waitForURL((url) => url.pathname === "/");
    await page.goForward();
    await page.waitForURL((url) => url.pathname === "/work/coup-online");
    await expect(page.locator("[data-carry-title]")).toBeVisible();
    expect(
      await page.evaluate(
        () => (window as MotionWindow).__motion?.moves.length,
      ),
      "back and forward start no move",
    ).toBe(before);

    const next = expectCleanMove(
      await moveBy(
        page,
        () =>
          press(page.locator(`main a[href="${studyHref("archelab")}"]`).last()),
        "/work/archelab",
      ),
      "Coup Online to ArcheLab",
    );
    expect(next.types).toEqual(["nav-forward", "open-archelab"]);
    expectSlide(next, "Coup Online to ArcheLab");

    const home = expectCleanMove(
      await moveBy(page, () => press(brandLink(page)), "/"),
      "ArcheLab home",
    );
    expect(home.types).toEqual(["nav-back", "close-archelab"]);
    expectSlide(home, "ArcheLab home");
    expect((await namesNow(page)).duplicates, "home at rest").toEqual([]);
  });

  test("REQ-MOT-01 REQ-I18N-01 on a right to left page the slide is mirrored", async ({
    page,
  }) => {
    await page.goto("/work");
    await waitForHydration(page);
    await page.evaluate(() => {
      document.documentElement.dir = "rtl";
    });
    const move = expectCleanMove(
      await moveBy(page, () => press(footerLink(page, "About")), "/about"),
      "/work to /about, right to left",
    );
    expectSlide(move, "/work to /about, right to left", { rtl: true });
  });

  test("REQ-MOT-02 REQ-TIER-03 on tier 3 a home row's title and picture morph into the study's, and the title back into the /work list as it closes", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "A phone shows one end of the pair at a time");
    test.setTimeout(ENGINE_TIMEOUT_MS + 60_000);
    await asTier3(page);
    await page.goto("/");
    expect((await waitForField(page)).tier).toBe(3);
    const study = page.locator('article[aria-labelledby="study-coup-online"]');
    await study.evaluate((element) =>
      element.scrollIntoView({ block: "center", behavior: "instant" }),
    );
    await page.waitForTimeout(800);
    const opened = expectCleanMove(
      await moveBy(
        page,
        () => press(study.locator('a[href="/work/coup-online"]')),
        "/work/coup-online",
      ),
      "a home row to Coup Online on tier 3",
    );
    expect(opened.types).toEqual(["nav-forward", "open-coup-online"]);
    expect(groupsOf(opened)).toEqual(
      expect.arrayContaining([
        "study-title-coup-online",
        "study-picture-coup-online",
      ]),
    );
    const closed = expectCleanMove(
      await moveBy(
        page,
        () => press(page.locator('main a[href="/work"]').first()),
        "/work",
      ),
      "Coup Online back to /work",
    );
    expect(groupsOf(closed)).toContain("study-title-coup-online");
  });

  for (const mode of ["calm mode", "reduced motion"] as const) {
    test(`REQ-MOT-01 REQ-MOT-05 REQ-MOT-06 REQ-A11Y-03 REQ-A11Y-04 with ${mode} a page move is a fade with nothing moving, the reveals fade in place and the figures stay as they are`, async ({
      page,
    }) => {
      test.setTimeout(90_000);
      if (mode === "calm mode") await withCalmKey(page);
      else await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/work");
      await waitForHydration(page);
      await expect(page.locator("html")).toHaveAttribute("data-calm", "");

      const opened = expectCleanMove(
        await moveBy(
          page,
          () => press(tableLink(page, "coup-online")),
          "/work/coup-online",
        ),
        "/work to Coup Online",
      );
      expect(opened.types, "the direction alone, so nothing morphs").toEqual([
        "nav-forward",
      ]);
      expectFadeOnly(opened, "/work to Coup Online");

      // The reveals below the first screen fade where they stand.
      await expect(page.locator("main")).toHaveAttribute(
        "data-reveals",
        "fade",
        {
          timeout: 15_000,
        },
      );
      await page.evaluate(() => {
        type Watch = { moved: string[]; revealed: number; written: string[] };
        const watch: Watch = { moved: [], revealed: 0, written: [] };
        Object.defineProperty(window, "__calmWatch", { value: watch });
        const items = Array.from(
          document.querySelectorAll("[data-reveal-waiting]"),
        );
        const still = (element: Element) => {
          const style = getComputedStyle(element);
          return (
            (style.transform === "none" ||
              style.transform === "matrix(1, 0, 0, 1, 0, 0)") &&
            (style.translate === "none" || style.translate === "0px") &&
            style.scale === "none"
          );
        };
        const tick = () => {
          for (const item of items) {
            for (const element of [
              item,
              ...Array.from(item.querySelectorAll("*")),
            ]) {
              if (!still(element)) {
                const name = `${element.tagName.toLowerCase()} ${getComputedStyle(element).transform} ${getComputedStyle(element).translate}`;
                if (!watch.moved.includes(name)) watch.moved.push(name);
              }
            }
          }
          watch.revealed = items.filter(
            (item) => !item.hasAttribute("data-reveal-waiting"),
          ).length;
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
        for (const digits of Array.from(
          document.querySelectorAll('[data-count-up] [data-part="digits"]'),
        )) {
          new MutationObserver(() => {
            watch.written.push(digits.textContent ?? "");
          }).observe(digits, {
            characterData: true,
            childList: true,
            subtree: true,
          });
        }
      });
      await scrollThrough(page);
      const watched = await page.evaluate(
        () =>
          (
            window as Window & {
              __calmWatch?: {
                moved: string[];
                revealed: number;
                written: string[];
              };
            }
          ).__calmWatch,
      );
      expect(watched?.revealed ?? 0, "blocks were revealed").toBeGreaterThan(0);
      expect(watched?.moved, "nothing moved as it showed").toEqual([]);
      expect(watched?.written, "the figures were never rewritten").toEqual([]);
      await expect(
        page.locator('[data-count-up] [data-part="digits"]'),
      ).toHaveText(wholesOn("/work/coup-online"));

      const closed = expectCleanMove(
        await moveBy(
          page,
          () => press(page.locator('main a[href="/work"]').first()),
          "/work",
        ),
        "Coup Online back to /work",
      );
      expect(closed.types).toEqual(["nav-back"]);
      expectFadeOnly(closed, "Coup Online back to /work");
    });
  }

  test.describe("on a 320 px screen", () => {
    test.use({ viewport: { width: 320, height: 640 } });

    for (const route of ROUTES) {
      test(`REQ-MOT-04 REQ-MOT-05 REQ-A11Y-01 ${route.path} has no sideways scroll at 320 px, at its top and once every reveal has played`, async ({
        page,
      }) => {
        test.setTimeout(60_000);
        await page.goto(route.path);
        await waitForHydration(page);
        const overflow = () =>
          page.evaluate(
            () =>
              document.documentElement.scrollWidth -
              document.documentElement.clientWidth,
          );
        expect(await overflow(), "at the top").toBe(0);
        // The reveals start after first content: scrolled past before that,
        // every block would stay as it is and none would play.
        if (route.path !== "/") {
          await expect(page.locator("main")).toHaveAttribute(
            "data-reveals",
            "rise",
            { timeout: 15_000 },
          );
          const { below, waiting } = await page.evaluate(() => ({
            below: [
              ...document.querySelectorAll("main [data-reveal], main h2"),
            ].filter((element) => {
              const box = element.getBoundingClientRect();
              return (
                box.width > 1 && box.height > 1 && box.top >= window.innerHeight
              );
            }).length,
            waiting: document.querySelectorAll("[data-reveal-waiting]").length,
          }));
          if (below > 0) {
            expect(waiting, "blocks wait below the screen").toBeGreaterThan(0);
          }
        }
        await scrollThrough(page, { step: 480 });
        await expect(page.locator("[data-reveal-waiting]")).toHaveCount(0);
        expect(await overflow(), "at the foot").toBe(0);
        // Every reveal ended whole and in its place, not only with its mark
        // cleared. The home page's titles are the story's own.
        if (route.path === "/") return;
        await expect
          .poll(
            () =>
              page.evaluate(() =>
                [
                  ...document.querySelectorAll(
                    "main [data-reveal], main h2, main h2 *",
                  ),
                ]
                  .filter((element) => {
                    const style = getComputedStyle(element);
                    return (
                      element.getClientRects().length > 0 &&
                      (Number(style.opacity) < 1 ||
                        !["none", "matrix(1, 0, 0, 1, 0, 0)"].includes(
                          style.transform,
                        ))
                    );
                  })
                  .map((element) =>
                    (element.textContent ?? "").trim().slice(0, 40),
                  ),
              ),
            { message: "revealed whole and in place" },
          )
          .toEqual([]);
      });
    }
  });

  test("REQ-MOT-04 REQ-MOT-05 REQ-PERF-03 no reveal and no hover shifts the layout", async ({
    page,
    isMobile,
  }) => {
    test.setTimeout(ENGINE_TIMEOUT_MS + 120_000);
    const hover = async (targets: Locator[]) => {
      if (isMobile) return;
      for (const target of targets) {
        await target.scrollIntoViewIfNeeded();
        await target.hover();
        await page.waitForTimeout(600);
      }
      await page.mouse.move(1, 1);
      await page.waitForTimeout(600);
    };
    const settle = async (path: string) => {
      await page.goto(path);
      await waitForHydration(page);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      if (path !== "/") {
        await expect(page.locator("main")).toHaveAttribute(
          "data-reveals",
          "rise",
          { timeout: 15_000 },
        );
      }
      await watchShifts(page);
    };
    const shifts: string[] = [];
    const collect = async (where: string) => {
      for (const shift of await readShifts(page)) {
        shifts.push(`${where}: ${shift.value} (${shift.sources.join(", ")})`);
      }
    };

    await settle("/work/coup-online");
    await scrollThrough(page);
    await hover([
      page.locator("main a[href='/work/archelab']").last(),
      page.locator("main a[href='/work/making-of']").last(),
      page.locator('footer [data-part="link-line"]').first(),
    ]);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await hover([
      page.locator('header [data-part="menu-button"]'),
      page.locator('header [data-part="palette-button"]'),
    ]);
    await collect("/work/coup-online");

    await settle("/work");
    await hover([
      page.locator('main tbody tr[data-study="coup-online"]'),
      tableLink(page, "archelab"),
    ]);
    await scrollThrough(page);
    await collect("/work");

    await settle("/about");
    await scrollThrough(page);
    await hover([
      page.locator("main [data-reveal] li, main li[data-reveal]").first(),
    ]);
    await collect("/about");

    if (!isMobile) {
      await page.goto("/");
      await waitForFieldShown(page);
      const row = page.locator('article[aria-labelledby="study-coup-online"]');
      await row.scrollIntoViewIfNeeded();
      await page.waitForTimeout(1_500);
      await watchShifts(page);
      await hover([
        row.locator('[data-stage="frame"]'),
        row.locator("a").first(),
      ]);
      await collect("/ a study row");
    }

    expect(shifts).toEqual([]);
  });

  const ARRIVALS: Record<
    string,
    { from: string; link: (page: Page) => Locator }
  > = {
    "/": { from: "/work", link: brandLink },
    "/work": { from: "/about", link: (page) => footerLink(page, "Work") },
    "/about": { from: "/work", link: (page) => footerLink(page, "About") },
    "/contact": { from: "/about", link: (page) => footerLink(page, "Contact") },
    "/v1": { from: "/work", link: (page) => footerLink(page, "v1 archive") },
    "/privacy": { from: "/work", link: (page) => footerLink(page, "Privacy") },
  };

  for (const route of ROUTES) {
    const study = studies.find(({ slug }) => studyHref(slug) === route.path);
    const arrival =
      study === undefined
        ? ARRIVALS[route.path]
        : { from: "/work", link: (page: Page) => tableLink(page, study.slug) };
    if (arrival === undefined) {
      throw new Error(`No way to reach ${route.path} by a link`);
    }

    test(`REQ-MOT-01 REQ-A11Y-01 ${route.path} has zero axe violations after a move to it from ${arrival.from}, and no view transition name held twice`, async ({
      page,
    }) => {
      test.setTimeout(ENGINE_TIMEOUT_MS + 60_000);
      await page.goto(arrival.from);
      await waitForHydration(page);
      expectCleanMove(
        await moveBy(page, () => press(arrival.link(page)), route.path),
        `${arrival.from} to ${route.path}`,
        { allowTimeout: true },
      );
      if (route.hasField) await waitForFieldShown(page);
      await transitionsDone(page);
      expect((await namesNow(page)).duplicates).toEqual([]);
      await expectNoAxeViolations(page);
    });
  }

  const COUNTED = [
    { path: "/work/coup-online", name: "Coup Online's results" },
    { path: "/work/archelab", name: "ArcheLab's results" },
    { path: "/", name: "the home page's study rows" },
  ];

  for (const { path, name } of COUNTED) {
    test(`REQ-MOT-06 each whole number in ${name} counts up once from 0 and ends exact, its width never changes and what is heard is the final value throughout`, async ({
      page,
    }) => {
      test.setTimeout(ENGINE_TIMEOUT_MS + 60_000);
      await page.goto(path);
      await waitForHydration(page);
      if (path === "/") await waitForFieldShown(page);
      const wholes = wholesOn(path);
      const counts = page.locator("[data-count-up]");
      await expect(counts).toHaveCount(wholes.length);

      // Every number is watched from before any comes on screen, since two
      // side by side count together.
      await counts.evaluateAll((elements) => {
        type CountLog = { shown: string[]; widths: number[]; heard: string[] };
        for (const element of elements) {
          const log: CountLog = { shown: [], widths: [], heard: [] };
          Object.defineProperty(element, "__countLog", {
            value: log,
            configurable: true,
          });
          const digits = element.querySelector('[data-part="digits"]');
          const heard = element.querySelector(".sr-only");
          if (digits === null || heard === null) continue;
          new MutationObserver(() => {
            log.shown.push(digits.textContent ?? "");
            log.widths.push(element.getBoundingClientRect().width);
          }).observe(digits, {
            characterData: true,
            childList: true,
            subtree: true,
          });
          new MutationObserver(() => {
            log.heard.push(heard.textContent ?? "");
          }).observe(heard, {
            characterData: true,
            childList: true,
            subtree: true,
          });
          log.widths.push(element.getBoundingClientRect().width);
        }
      });
      // The count up starts after first content and leaves a number already
      // in view then as it is, so the page stays at its top until the
      // story, or the reveals, which start at the same moment, have begun.
      if (path === "/") await waitForStory(page);
      else {
        await expect(page.locator("main")).toHaveAttribute(
          "data-reveals",
          "rise",
          { timeout: 15_000 },
        );
      }

      for (const [index, exact] of wholes.entries()) {
        const count = counts.nth(index);
        const readLog = () =>
          count.evaluate(
            (element) =>
              (
                element as Element & {
                  __countLog?: {
                    shown: string[];
                    widths: number[];
                    heard: string[];
                  };
                }
              ).__countLog ?? { shown: [], widths: [], heard: [] },
          );
        await count.scrollIntoViewIfNeeded();
        // Heard while it counts: the exact value alone.
        await expect
          .poll(async () => (await readLog()).shown.length, {
            message: `${exact} starts to count`,
            timeout: 10_000,
          })
          .toBeGreaterThan(0);
        const spoken = await count.locator("xpath=..").ariaSnapshot();
        expect(spoken, "heard during the count").toContain(exact);
        expect(spoken.replace(exact, ""), "no other figure heard").not.toMatch(
          /\d/,
        );
        await expect(count.locator('[data-part="digits"]')).toHaveText(exact, {
          timeout: 5_000,
        });
        const log = await readLog();
        const values = log.shown.map((text) =>
          Number(text.replaceAll(",", "")),
        );
        expect(log.shown[0], `${exact} starts at 0`).toBe("0");
        expect(log.shown.at(-1), `${exact} ends exact`).toBe(exact);
        expect(log.shown.length, `${exact} counted through`).toBeGreaterThan(2);
        for (let at = 1; at < values.length; at += 1) {
          expect(
            values[at],
            `${exact} never falls back`,
          ).toBeGreaterThanOrEqual(values[at - 1] ?? 0);
        }
        expect(
          Math.max(...log.widths) - Math.min(...log.widths),
          `${exact} keeps its width`,
        ).toBeLessThan(0.5);
        expect(log.heard, `${exact} heard unchanged`).toEqual([]);
      }

      // Once only: away to the top and back, and nothing is written again.
      const written = () =>
        counts.evaluateAll((elements) =>
          elements.map(
            (element) =>
              (element as Element & { __countLog?: { shown: string[] } })
                .__countLog?.shown.length ?? 0,
          ),
        );
      const once = await written();
      await page.evaluate(() =>
        window.scrollTo({ top: 0, behavior: "instant" }),
      );
      await expect(counts.first()).not.toBeInViewport();
      for (let index = 0; index < wholes.length; index += 1) {
        await counts.nth(index).scrollIntoViewIfNeeded();
        await expect(counts.nth(index)).toBeInViewport();
        await page.waitForTimeout(500);
      }
      expect(await written(), "counted once only").toEqual(once);
    });
  }
});

test.describe("with the analytics card showing", () => {
  test.beforeEach(async ({ context }) => {
    await withoutLoader(context);
    await interceptAnalytics(context, { mode: "quiet" });
    await stubTurnstile(context);
    await withSoundHintSeen(context);
    await recordMoves(context);
  });

  test("REQ-MOT-01 REQ-PRIV-01 the bar and the analytics pill hold still through a move there and back", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.goto("/work");
    await waitForHydration(page);
    const card = page.locator('[data-part="consent-card"]');
    await expect(card).toBeVisible();
    await transitionsDone(page);
    const bar = page.locator("header").first();
    const boxes = async () => ({
      bar: await bar.boundingBox(),
      card: await card.boundingBox(),
    });
    const before = await boxes();

    const legs = [
      {
        name: "/work to Making-of",
        link: tableLink(page, "making-of"),
        path: "/work/making-of",
      },
      {
        name: "Making-of back to /work",
        link: page.locator('main a[href="/work"]').first(),
        path: "/work",
      },
    ];
    for (const leg of legs) {
      const move = expectCleanMove(
        await moveBy(page, () => press(leg.link), leg.path),
        leg.name,
      );
      for (const held of ["site-bar", "consent-pill"]) {
        expect(
          move.oldNames.map(({ name }) => name),
          `${leg.name}: ${held} named on the page left`,
        ).toContain(held);
        expect(
          (move.newNames ?? []).map(({ name }) => name),
          `${leg.name}: ${held} named on the page arrived at`,
        ).toContain(held);
        expect(
          move.animations.filter(({ pseudo }) => pseudo.endsWith(`(${held})`)),
          `${leg.name}: ${held} has no animation`,
        ).toEqual([]);
        const group = move.samples[`::view-transition-group(${held})`];
        expect(group?.transform.length, `${leg.name}: ${held} stays put`).toBe(
          1,
        );
        expect(group?.animation, `${leg.name}: ${held}`).toEqual(["none"]);
        expect(
          move.samples[`::view-transition-old(${held})`]?.display,
          `${leg.name}: ${held}'s old picture is hidden`,
        ).toEqual(["none"]);
      }
      expect(await boxes(), `${leg.name}: in place after`).toEqual(before);
    }
  });
});
