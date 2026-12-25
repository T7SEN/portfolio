import { expect, test, type Locator, type Page } from "@playwright/test";

import { heroCopy, STATIC_TIER } from "../src/content/hero";
import {
  asVisitor,
  CARD,
  cardSettled,
  interceptAnalytics,
} from "./support/analytics";
import { expectNoAxeViolations } from "./support/axe";
import {
  FORM,
  roleLabel,
  sendButton,
  stubTurnstile,
  TURNSTILE_HOST as TURNSTILE,
  WIDGET_BOX,
} from "./support/contact";
import {
  menuButton,
  menuDialog,
  openMenu,
  paletteButton,
  paletteDialog,
  paletteInput,
  paletteShown,
  soundPanel,
  soundSwitch,
  soundToggle,
  transitionsDone,
  waitForHandlers,
  waitForHydration,
  withSoundHintSeen,
} from "./support/interface";
import { withCalmKey, withoutLoader } from "./support/loader";
import { readShifts, watchShifts } from "./support/motion";
import { quietServices } from "./support/quiet";
import { ROUTES } from "./support/routes";
import { scrollToSlide } from "./support/story";
import { afterTwoFrames, asTier3, ENGINE_TIMEOUT_MS } from "./support/tiers";

// Phones and accessibility beyond what the other specs hold: axe on the
// sound panel, the overlays away from the home page and calm mode
// (REQ-A11Y-01), a phone held sideways (REQ-NAV-01), a visitor's own text
// spacing (WCAG 1.4.12), contrast themes, and what the analytics card and a
// blocked security check may never cover or move.

test.beforeEach(async ({ context }) => {
  await withSoundHintSeen(context);
});

async function open(page: Page, path: string): Promise<void> {
  await withoutLoader(page);
  await page.goto(path);
  await waitForHydration(page);
}

for (const { path, calm } of [
  { path: "/", calm: false },
  { path: "/", calm: true },
  { path: "/contact", calm: false },
  { path: "/work/coup-online", calm: true },
]) {
  test(`REQ-A11Y-01 REQ-A11Y-04 on ${path}${calm ? " in calm mode" : ""} axe finds nothing on the open sound panel, menu and palette`, async ({
    page,
    context,
  }) => {
    await quietServices(context);
    if (calm) await withCalmKey(page);
    await open(page, path);

    await waitForHandlers(soundToggle(page));
    await soundToggle(page).click();
    await expect(soundPanel(page)).toBeVisible();
    await transitionsDone(page);
    await expectNoAxeViolations(page);
    await page.keyboard.press("Escape");
    await expect(soundPanel(page)).toBeHidden();

    await waitForHandlers(menuButton(page));
    await openMenu(page);
    await transitionsDone(page);
    await expectNoAxeViolations(page);
    await page.keyboard.press("Escape");
    await expect(menuDialog(page)).toBeHidden();

    await paletteButton(page).click();
    await expect(paletteDialog(page)).toBeVisible();
    await paletteShown(page);
    await transitionsDone(page);
    await expectNoAxeViolations(page);
  });
}

const HERO = heroCopy(STATIC_TIER);

for (const size of [
  { width: 640, height: 360 },
  { width: 667, height: 375 },
  { width: 812, height: 375 },
  { width: 932, height: 430 },
]) {
  test.describe(`on a phone held sideways, ${size.width} by ${size.height}`, () => {
    test.use({ viewport: size });

    test(`REQ-NAV-01 at ${size.width} by ${size.height} See the work, Send a message and Skip intro share a row, Calm with them on the first screen, 44 px tall, and the page does not scroll sideways`, async ({
      page,
      context,
    }) => {
      await quietServices(context);
      await open(page, "/");
      const middles: number[] = [];
      for (const name of [
        HERO.primaryAction,
        HERO.secondaryAction,
        HERO.cornerControl,
      ]) {
        const link = page.getByRole("main").getByRole("link", {
          name,
          exact: true,
        });
        await expect(link.first()).toBeInViewport({ ratio: 1 });
        const box = await link.first().boundingBox();
        expect(box?.height ?? 0, name).toBeGreaterThanOrEqual(44);
        middles.push((box?.y ?? 0) + (box?.height ?? 0) / 2);
      }
      // One row of the three.
      expect(Math.max(...middles) - Math.min(...middles)).toBeLessThan(2);
      // Beside them, or on a second row below 704 px.
      const calm = page.getByRole("main").getByRole("switch").first();
      await expect(calm).toBeInViewport({ ratio: 1 });
      expect((await calm.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(
        44,
      );
      expect(await sidewaysRoom(page)).toBeLessThanOrEqual(0);
    });
  });
}

for (const size of [
  // Half of a 1920 by 1080 screen, just under the tall picture's last shape,
  // and just over it.
  { width: 960, height: 945 },
  { width: 1000, height: 805 },
  { width: 1040, height: 820 },
]) {
  test.describe(`in a window of ${size.width} by ${size.height}`, () => {
    test.use({ viewport: size });

    test(`REQ-TIER-03 at ${size.width} by ${size.height} the whole T7SEN wordmark of tier 3's still is on the screen`, async ({
      page,
      context,
      isMobile,
    }) => {
      test.skip(isMobile, "Windows on a desktop.");
      await quietServices(context);
      await asTier3(page);
      await open(page, "/");
      await page.locator('section[data-chapter="bloom"]').evaluate((section) =>
        window.scrollTo({
          top: section.getBoundingClientRect().top + window.scrollY + 40,
          behavior: "instant",
        }),
      );
      const still = page.locator('[data-part="field-still"]');
      await expect(still).toHaveClass(/(?:^|\s)opacity-100(?:\s|$)/);

      // Where the letters are in the picture's own pixels, then where the
      // page draws them: the picture covers its box from the middle.
      const letters = await still.locator("img").evaluate((element) => {
        const image = element as HTMLImageElement;
        const { naturalWidth, naturalHeight } = image;
        const canvas = document.createElement("canvas");
        canvas.width = naturalWidth;
        canvas.height = naturalHeight;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (context === null) throw new Error("no 2D canvas");
        context.drawImage(image, 0, 0);
        const { data } = context.getImageData(
          0,
          0,
          naturalWidth,
          naturalHeight,
        );
        const bright: number[] = [];
        for (let x = 0; x < naturalWidth; x += 1) {
          let lit = 0;
          for (let y = 0; y < naturalHeight; y += 1) {
            if ((data[(y * naturalWidth + x) * 4 + 1] ?? 0) > 150) lit += 1;
          }
          if (lit > 8) bright.push(x);
        }
        const box = image.getBoundingClientRect();
        const scale = Math.max(
          box.width / naturalWidth,
          box.height / naturalHeight,
        );
        const start = box.left + (box.width - naturalWidth * scale) / 2;
        const first = bright[0] ?? 0;
        const last = bright.at(-1) ?? 0;
        return {
          file: image.currentSrc.split("/").pop(),
          share: (last - first) / naturalWidth,
          left: start + first * scale,
          right: start + (last + 1) * scale,
        };
      });
      const line = `wordmark ${size.width} by ${size.height}: ${JSON.stringify(letters)}`;
      console.log(line);
      // The letters were found: they fill more than half of either picture.
      expect(letters.share, line).toBeGreaterThan(0.5);
      expect(letters.left, line).toBeGreaterThanOrEqual(0);
      expect(letters.right, line).toBeLessThanOrEqual(size.width);
    });
  });
}

/**
 * How far the page runs past the screen's width, in px. By the document's
 * own width: on a phone the window's grows with whatever overflows it.
 */
function sidewaysRoom(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
}

// The values WCAG 1.4.12 names.
const TEXT_SPACING =
  "* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-block-end: 2em !important; }";

/** The visible links, buttons, switches and labels that end past the screen's sides. */
function cutControls(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [
      ...document.querySelectorAll<HTMLElement>(
        "a, button, form label, h1, h2, h3",
      ),
    ]
      .filter((element) =>
        element.checkVisibility({ visibilityProperty: true }),
      )
      .filter(
        (element) =>
          element.closest(
            '[data-part="pass-screen"], [aria-hidden="true"], .sr-only',
          ) === null && !element.classList.contains("sr-only"),
      )
      .flatMap((element) => {
        const { left, right, width } = element.getBoundingClientRect();
        const isCut =
          width > 1 &&
          (left < -1 || right > document.documentElement.clientWidth + 1);
        return isCut
          ? [
              `${element.tagName} "${(element.textContent ?? "").trim().slice(0, 40)}" ${Math.round(left)} to ${Math.round(right)}`,
            ]
          : [];
      }),
  );
}

for (const { path } of ROUTES) {
  test(`REQ-A11Y-01 ${path} with a visitor's own text spacing cuts no control and no heading, the analytics card included, and does not scroll sideways`, async ({
    page,
    context,
  }) => {
    await asVisitor(page);
    await interceptAnalytics(page);
    await stubTurnstile(context);
    await open(page, path);
    await cardSettled(page);
    await page.addStyleTag({ content: TEXT_SPACING });
    await afterTwoFrames(page);
    expect(await cutControls(page)).toEqual([]);
    expect(await sidewaysRoom(page)).toBeLessThanOrEqual(0);
  });
}

/** Two pictures of one control differ, so its two states can be told apart. */
async function looksDifferent(
  control: Locator,
  change: () => Promise<void>,
  what: string,
): Promise<void> {
  const page = control.page();
  await page.mouse.move(0, 0);
  const before = await control.screenshot({ animations: "disabled" });
  await change();
  await page.mouse.move(0, 0);
  await afterTwoFrames(page);
  const after = await control.screenshot({ animations: "disabled" });
  expect(before.equals(after), `${what} looks the same in both states`).toBe(
    false,
  );
}

for (const colorScheme of ["dark", "light"] as const) {
  test(`REQ-A11Y-06 in a ${colorScheme} contrast theme the chosen role, the sound switches, Calm and the palette's active row can be seen`, async ({
    page,
    context,
  }) => {
    await quietServices(context);
    await page.emulateMedia({ forcedColors: "active", colorScheme });
    await open(page, "/contact");

    // Focus draws a ring of its own, so it is taken away before each picture.
    const unfocus = () =>
      page.evaluate(() => {
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
      });

    await expect(page.locator(FORM)).toBeVisible();
    const role = page
      .locator(`${FORM} label`)
      .filter({ hasText: roleLabel("client") });
    await looksDifferent(
      role,
      async () => {
        await role.click();
        await unfocus();
      },
      "the chosen role",
    );

    await waitForHandlers(soundToggle(page));
    await soundToggle(page).click();
    const ticks = soundSwitch(page, "Interface sounds");
    await expect(ticks).toBeVisible();
    await page.keyboard.press("Tab");
    const wasOn = await ticks.isChecked();
    // The track alone: the row's words may change with the state.
    await looksDifferent(
      ticks.locator('[aria-hidden="true"]').last(),
      async () => {
        await ticks.click();
        await expect(ticks).toBeChecked({ checked: !wasOn });
      },
      "a sound switch",
    );
    await page.keyboard.press("Escape");

    await openMenu(page);
    await transitionsDone(page);
    const calm = menuDialog(page).getByRole("switch", { name: /calm/i });
    await looksDifferent(
      calm.locator('[aria-hidden="true"]').last(),
      async () => {
        await calm.click();
        await expect(calm).toBeChecked();
        await transitionsDone(page);
      },
      "the Calm switch",
    );
    await page.keyboard.press("Escape");
    await expect(menuDialog(page)).toBeHidden();

    await paletteButton(page).click();
    await paletteShown(page);
    await transitionsDone(page);
    const row = paletteDialog(page).getByRole("option").first();
    await expect(row).toHaveAttribute("aria-selected", "true");
    await expect(row).toHaveCSS("outline-style", "solid");
    await paletteInput(page).press("ArrowDown");
    await expect(row).toHaveCSS("outline-style", "none");
  });
}

test("REQ-A11Y-02 Tab goes round the open palette, from Close back to the search field", async ({
  page,
  context,
}) => {
  await quietServices(context);
  await open(page, "/work");
  await waitForHandlers(paletteButton(page));
  await paletteButton(page).click();
  await paletteShown(page);
  await expect(paletteInput(page)).toBeFocused();
  const close = paletteDialog(page).getByRole("button", { name: /^Close/ });
  await page.keyboard.press("Tab");
  await expect(close).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(paletteInput(page)).toBeFocused();
});

// A phone's keyboard, which Playwright has none of: only the visual viewport
// knows the room it leaves (keyboard-room.ts).
for (const { width, height, room } of [
  { width: 667, height: 375, room: 160 },
  { width: 320, height: 568, room: 260 },
]) {
  test(`REQ-NAV-04 REQ-A11Y-02 at ${width} by ${height} with a keyboard up the tier choices, their note and a failed copy's address can all be reached under the search field`, async ({
    page,
    context,
  }) => {
    await quietServices(context);
    await page.setViewportSize({ width, height });
    await page.addInitScript(
      ({ room, width }) => {
        const viewport = Object.assign(new EventTarget(), {
          width,
          height: room,
          offsetTop: 0,
          offsetLeft: 0,
          scale: 1,
        });
        Object.defineProperty(window, "visualViewport", { value: viewport });
        Object.defineProperty(navigator, "clipboard", { value: undefined });
      },
      { room, width },
    );
    await open(page, "/work");
    await waitForHandlers(paletteButton(page));
    await paletteButton(page).click();
    await paletteShown(page);
    const palette = paletteDialog(page);
    const field = paletteInput(page);

    // Whether an element is whole between the search field and the panel's
    // foot.
    const isWhole = (target: Locator) =>
      target.evaluate((element) => {
        const panel = element.closest('[data-part="palette"]');
        const input = panel?.querySelector("[cmdk-input]");
        const list = element.closest("[cmdk-list]");
        const box = element.getBoundingClientRect();
        const top = input?.parentElement?.getBoundingClientRect().bottom ?? 0;
        const foot = Math.min(
          panel?.getBoundingClientRect().bottom ?? 0,
          list?.getBoundingClientRect().bottom ?? Number.POSITIVE_INFINITY,
        );
        return box.top >= top - 1 && box.bottom <= foot + 1;
      });

    await field.fill("tier");
    await page.keyboard.press("Enter");
    const choices = palette.locator("[cmdk-item]");
    await expect(choices).toHaveCount(4);
    for (let press = 0; press < 4; press += 1) {
      const active = palette.locator('[cmdk-item][aria-selected="true"]');
      await expect
        .poll(() => isWhole(active), { message: `choice ${press}` })
        .toBe(true);
      await page.keyboard.press("ArrowDown");
    }
    const note = palette.locator('[data-part="palette-tier-note"]');
    await note.scrollIntoViewIfNeeded();
    expect(await isWhole(note)).toBe(true);

    await palette.locator('[data-part="palette-back"]').click();
    await field.fill("copy");
    await page.keyboard.press("Enter");
    const address = palette.locator('[data-part="palette-address"]');
    await expect(address).toBeFocused();
    await expect.poll(() => isWhole(address)).toBe(true);
    // The search field and Close stay where they were.
    await expect(field).toBeInViewport({ ratio: 1 });
  });
}

test("REQ-NAV-03 REQ-A11Y-01 at 375 px with text at twice its size the menu keeps its preview's words and does not scroll sideways", async ({
  page,
  context,
}) => {
  await quietServices(context);
  await page.setViewportSize({ width: 375, height: 812 });
  await open(page, "/work");
  await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
  const menu = await openMenu(page);
  const link = menu.locator("aside a");
  await link.scrollIntoViewIfNeeded();
  const box = await link.boundingBox();
  expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
  expect((box?.x ?? 0) + (box?.width ?? 999)).toBeLessThanOrEqual(375);
  // The words take the card's width under the picture. Its three lines are
  // the design at every size.
  const words = await menu.locator("aside > :last-child").boundingBox();
  expect(words?.width ?? 0).toBeGreaterThanOrEqual(300);
  expect(
    await menu.evaluate((element) => element.scrollWidth - element.clientWidth),
  ).toBeLessThanOrEqual(0);
});

test("REQ-PRIV-01 REQ-A11Y-02 at a page's end the analytics card covers no link of the footer", async ({
  page,
  context,
}) => {
  await asVisitor(page);
  await interceptAnalytics(page);
  await stubTurnstile(context);
  for (const path of ["/work", "/about", "/v1"]) {
    await open(page, path);
    const card = await cardSettled(page);
    await page.evaluate(() =>
      window.scrollTo({
        top: document.documentElement.scrollHeight,
        behavior: "instant",
      }),
    );
    await afterTwoFrames(page);
    const covered = await card.evaluate((element) => {
      if (element.hasAttribute("data-give-way")) return ["the card gave way"];
      const over = element.getBoundingClientRect();
      return [
        ...document.querySelectorAll<HTMLElement>(
          "body > footer a, body > footer button",
        ),
      ]
        .filter((control) => {
          const box = control.getBoundingClientRect();
          return (
            box.width > 0 &&
            box.left < over.right &&
            over.left < box.right &&
            box.top < over.bottom &&
            over.top < box.bottom
          );
        })
        .map((control) => control.textContent);
    });
    expect(covered, path).toEqual([]);
  }
});

test("REQ-PRIV-01 REQ-ENG-09 while the making-of slide is held the analytics card never lies over its buttons or its hint", async ({
  page,
  context,
}) => {
  test.setTimeout(ENGINE_TIMEOUT_MS + 30_000);
  await asVisitor(page);
  await interceptAnalytics(page);
  await stubTurnstile(context);
  await open(page, "/");
  await page.locator(CARD).waitFor({ state: "attached" });
  await expect(page.locator('[data-part="pass-next"]')).toBeVisible();
  let shown = 0;
  for (const progress of [0, 0.25, 0.5, 0.75, 1]) {
    await scrollToSlide(page, progress);
    // The card takes its place on the frame after the scroll.
    await page.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(done)),
        ),
    );
    const card = await cardSettled(page);
    if (!(await card.evaluate((it) => it.hasAttribute("data-give-way")))) {
      shown += 1;
    }
    const covered = await card.evaluate((element) => {
      if (element.hasAttribute("data-give-way")) return [];
      const over = element.getBoundingClientRect();
      return ["pass-previous", "pass-next", "pass-hint"].filter((part) => {
        const box = document
          .querySelector(`[data-part="${part}"]`)
          ?.getBoundingClientRect();
        return (
          box !== undefined &&
          box.left < over.right &&
          over.left < box.right &&
          box.top < over.bottom &&
          over.top < box.bottom
        );
      });
    });
    expect(covered, `at ${progress} of the slide`).toEqual([]);
  }
  // On a wide screen the row leaves it room, so a card that never shows is
  // not what this test passes on.
  if ((page.viewportSize()?.width ?? 0) >= 1024) {
    expect(shown).toBeGreaterThan(0);
  }
});

test("REQ-PERF-03 REQ-FORM-04 with the security check blocked the form says so in the check's own place and Send does not move", async ({
  page,
  context,
}) => {
  await quietServices(context);
  // Held first, so the form is on screen before the refusal comes.
  await context.unroute(TURNSTILE);
  let refuse: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    refuse = resolve;
  });
  await context.route(TURNSTILE, async (route) => {
    await held;
    await route.abort("blockedbyclient").catch(() => undefined);
  });
  await open(page, "/contact");
  await page.locator(WIDGET_BOX).scrollIntoViewIfNeeded();
  await page.evaluate(() => document.fonts.ready);
  await watchShifts(page);
  const before = await sendButton(page).boundingBox();
  refuse();
  await expect(
    page.locator(`${FORM} [data-contact-status="check"]`),
  ).not.toBeEmpty({
    timeout: 15_000,
  });
  await afterTwoFrames(page);
  expect(await sendButton(page).boundingBox()).toEqual(before);
  expect(await readShifts(page)).toEqual([]);
});

// Phone widths where a title, or two controls in a row, can need another line
// before their font arrives or after it.
for (const width of [360, 375, 390, 395]) {
  test(`REQ-PERF-03 at ${width} px the page keeps its place on every route when the fonts arrive after the first paint`, async ({
    page,
    context,
  }) => {
    test.setTimeout(120_000);
    await quietServices(context);
    await withoutLoader(context);
    await page.setViewportSize({ width, height: 812 });
    for (const { path } of ROUTES) {
      let release: () => void = () => undefined;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route(/\.woff2(\?|$)/, async (route) => {
        await held;
        await route.continue().catch(() => undefined);
      });
      await page.goto(path, { waitUntil: "commit" });
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      // The browser gives a preloaded font a moment before it paints without.
      await expect
        .poll(() =>
          page.evaluate(() => performance.getEntriesByType("paint").length > 0),
        )
        .toBe(true);
      await watchShifts(page);
      release();
      await page.evaluate(() => document.fonts.ready);
      await afterTwoFrames(page);
      const shifts = await readShifts(page);
      const total = shifts.reduce((sum, { value }) => sum + value, 0);
      expect(total, `${path}: ${JSON.stringify(shifts)}`).toBeLessThanOrEqual(
        0.05,
      );
      await page.unroute(/\.woff2(\?|$)/);
    }
  });
}
