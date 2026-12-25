import { expect, test, type Locator, type Page } from "@playwright/test";

import {
  menuButton,
  menuDialog,
  openMenu,
  paletteDialog,
  waitForHandlers,
  waitForHydration,
  withSoundHintSeen,
} from "./support/interface";
import { withoutLoader } from "./support/loader";
import { readShifts, watchShifts } from "./support/motion";
import { quietServices } from "./support/quiet";
import { asTier3 } from "./support/tiers";

// The site's effects, read as the browser computes them: hover, focus and press
// (REQ-MOT-04), a page printed before it was scrolled (REQ-CNT-01), a figure
// jumped past (REQ-MOT-06), the menu shut, calmed or left part way (REQ-MOT-07)
// and the scroll rail (REQ-MOT-08).

const RAIL = '[data-part="scroll-rail"]';
const THUMB = '[data-rail-piece="thumb"]';

test.beforeEach(async ({ context }) => {
  await quietServices(context);
  await withSoundHintSeen(context);
});

async function open(page: Page, path: string): Promise<void> {
  await withoutLoader(page);
  await page.goto(path);
  await waitForHydration(page);
}

async function revealsReady(page: Page): Promise<void> {
  await expect(page.locator("main")).toHaveAttribute("data-reveals", "rise", {
    timeout: 15_000,
  });
}

/** One computed property of an element, as it is now. */
function css(target: Locator, name: string): Promise<string> {
  return target.evaluate(
    (element, property) => getComputedStyle(element).getPropertyValue(property),
    name,
  );
}

test.describe("hover, focus and press", () => {
  test.skip(({ isMobile }) => isMobile, "Hover needs a pointer that hovers");

  // The lift of each kind of control, and what lights up with it.
  const TARGETS = [
    {
      name: "a pill",
      path: "/about",
      target: (page: Page) => page.locator('header [data-part="menu-button"]'),
      lift: "0px -2px",
      light: "box-shadow",
    },
    {
      name: "a previous or next card",
      path: "/work/coup-online",
      target: (page: Page) =>
        page.locator('main a[href="/work/archelab"]').last(),
      lift: "0px -3px",
      light: "box-shadow",
    },
  ] as const;

  for (const { name, path, target, lift, light } of TARGETS) {
    test(`REQ-MOT-04 REQ-A11Y-04 ${name} lifts and lights under the pointer and on keyboard focus, and calm keeps the light alone`, async ({
      page,
    }) => {
      await open(page, path);
      await revealsReady(page);
      const control = target(page);
      await control.scrollIntoViewIfNeeded();
      await page.mouse.move(1, 400);
      await expect(control).toHaveCSS("translate", "none");
      const dark = await css(control, light);

      await control.hover();
      await expect(control).toHaveCSS("translate", lift);
      expect(await css(control, light), "lit").not.toBe(dark);
      await page.mouse.down();
      await expect(control).toHaveCSS("translate", /^(none|0px)$/);
      await expect(control).not.toHaveCSS("scale", "none");
      // Let go elsewhere, so the press opens nothing.
      await page.mouse.move(1, 400);
      await page.mouse.up();
      await expect(control).toHaveCSS("translate", "none");
      await expect(control).toHaveCSS(light, dark);

      // A key first, so the browser shows focus as it does for a keyboard.
      await page.keyboard.press("Shift");
      await control.focus();
      await expect(control).toHaveCSS("translate", lift);
      await expect(control).not.toHaveCSS(light, dark);
      await control.blur();

      await page.evaluate(() =>
        document.documentElement.setAttribute("data-calm", ""),
      );
      await control.hover();
      await expect(control).not.toHaveCSS(light, dark);
      await expect(control).toHaveCSS("translate", "none");
    });
  }

  test("REQ-MOT-04 REQ-A11Y-04 a link's glow line draws under the pointer and on keyboard focus, and in calm lies whole and only fades in", async ({
    page,
  }) => {
    await open(page, "/about");
    const link = page
      .locator("footer")
      .getByRole("link", { name: "Work", exact: true });
    const line = link.locator('[data-part="link-line"]');
    await link.scrollIntoViewIfNeeded();
    await expect(line).toHaveCSS("background-size", /^0% 2px/);
    await link.hover();
    await expect(line).toHaveCSS("background-size", /^100% 2px/);
    await page.mouse.move(1, 1);
    await expect(line).toHaveCSS("background-size", /^0% 2px/);
    await page.keyboard.press("Shift");
    await link.focus();
    await expect(line).toHaveCSS("background-size", /^100% 2px/);
    await link.blur();

    await page.evaluate(() =>
      document.documentElement.setAttribute("data-calm", ""),
    );
    await expect(line).toHaveCSS("background-size", /^100% 2px/);
    const unlit = await css(line, "background-image");
    await link.hover();
    await expect
      .poll(() => css(line, "background-image"), { message: "the glow lights" })
      .not.toBe(unlit);
  });

  test("REQ-MOT-04 REQ-A11Y-04 a /work row lights its background, and a home row lifts its frame, by pointer and by focus", async ({
    page,
  }) => {
    await open(page, "/work");
    const row = page.locator('main tbody tr[data-study="coup-online"]');
    const clear = await css(row, "background-color");
    await row.hover();
    await expect(row).not.toHaveCSS("background-color", clear);
    await page.mouse.move(1, 1);
    await expect(row).toHaveCSS("background-color", clear);
    await page.keyboard.press("Shift");
    await row.getByRole("link").first().focus();
    await expect(row).not.toHaveCSS("background-color", clear);

    await open(page, "/");
    const study = page.locator('article[aria-labelledby="study-coup-online"]');
    const frame = study.locator('[data-stage="frame"]');
    const link = study.locator('a[href="/work/coup-online"]');
    await link.scrollIntoViewIfNeeded();
    await page.mouse.move(1, 1);
    await expect(frame).toHaveCSS("translate", "none");
    await link.hover();
    await expect(frame).toHaveCSS("translate", "0px -4px");
    await page.mouse.move(1, 1);
    await expect(frame).toHaveCSS("translate", "none");
    await page.keyboard.press("Shift");
    await link.focus();
    await expect(frame).toHaveCSS("translate", "0px -4px");
    await page.evaluate(() =>
      document.documentElement.setAttribute("data-calm", ""),
    );
    await expect(frame).toHaveCSS("translate", "none");
  });
});

test("REQ-CNT-01 REQ-MOT-05 REQ-MOT-06 a page printed before it was scrolled shows every title, block and figure", async ({
  page,
  isMobile,
}) => {
  test.setTimeout(60_000);
  for (const path of ["/work/coup-online", "/about", "/privacy", "/"]) {
    await page.emulateMedia({ media: "screen" });
    await open(page, path);
    if (path !== "/") await revealsReady(page);
    // A waiting title is held back by its words, each at opacity 0, never by
    // the title's own box: some must wait here, or the check below looks at
    // a page with nothing to hold.
    await expect
      .poll(
        () =>
          page.evaluate(
            () =>
              [...document.querySelectorAll("main h2 *")].filter(
                (word) => getComputedStyle(word).opacity === "0",
              ).length,
          ),
        { message: `${path}: words wait below the screen`, timeout: 30_000 },
      )
      .toBeGreaterThan(0);
    // With a fine pointer the rail stands on every page here, so its absence
    // in print is the print rule's doing.
    if (!isMobile) {
      await expect(page.locator(RAIL), `${path}: the rail`).toBeVisible();
    }
    await page.emulateMedia({ media: "print" });
    await expect(page.locator(RAIL), `${path}: the rail`).toBeHidden();
    const printed = await page.evaluate(() => {
      const faint = (element: Element) => {
        for (
          let node: Element | null = element;
          node !== null;
          node = node.parentElement
        ) {
          if (Number(getComputedStyle(node).opacity) < 1) return true;
        }
        return false;
      };
      // The words of a split title are aria-hidden, since the title carries
      // its name, yet they are what prints: only the unseen copies are left
      // out.
      const shown = [
        ...document.querySelectorAll(
          "main h2, main h2 *, [data-reveal], [data-story-intro]",
        ),
      ].filter(
        (element) =>
          element.getClientRects().length > 0 &&
          element.closest(".sr-only") === null,
      );
      return {
        looked: shown.length,
        faint: shown
          .filter(faint)
          .map((element) => (element.textContent ?? "").trim().slice(0, 40)),
        figures: [...document.querySelectorAll("[data-count-up]")].map(
          (element) => ({
            digits: [
              ...element.querySelectorAll<HTMLElement>('[data-part="digits"]'),
            ].filter((each) =>
              each.checkVisibility({ visibilityProperty: true }),
            ).length,
            exact: [
              ...element.querySelectorAll<HTMLElement>('[data-part="exact"]'),
            ].filter(
              (each) =>
                each.checkVisibility({ visibilityProperty: true }) &&
                each.textContent ===
                  element.querySelector(".sr-only")?.textContent,
            ).length,
          }),
        ),
      };
    });
    expect(printed.looked, `${path}: titles and blocks`).toBeGreaterThan(3);
    expect(printed.faint, `${path}: held back in print`).toEqual([]);
    for (const figure of printed.figures) {
      expect(figure, `${path}: a figure prints exact`).toEqual({
        digits: 0,
        exact: 1,
      });
    }
  }
});

test("REQ-MOT-06 a figure the visitor jumped past stays exact when they scroll back up to it", async ({
  page,
}) => {
  await open(page, "/work/coup-online");
  await revealsReady(page);
  // The count up starts with the reveals, a moment later at most.
  await page.waitForTimeout(500);
  const digits = page.locator('main [data-part="digits"]');
  const exact = await page
    .locator("main [data-count-up] .sr-only")
    .allTextContents();
  await page.evaluate(() => {
    const written: string[] = [];
    Object.defineProperty(window, "__written", { value: written });
    window.scrollTo({
      top: document.documentElement.scrollHeight,
      behavior: "instant",
    });
  });
  await expect(digits).toHaveText(exact);
  await page.evaluate(() => {
    const { __written } = window as Window & { __written?: string[] };
    for (const element of document.querySelectorAll('[data-part="digits"]')) {
      new MutationObserver(() =>
        __written?.push(element.textContent ?? ""),
      ).observe(element, {
        characterData: true,
        childList: true,
        subtree: true,
      });
    }
  });
  await digits.first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(1_500);
  expect(
    await page.evaluate(
      () => (window as Window & { __written?: string[] }).__written,
    ),
    "no figure went back to 0",
  ).toEqual([]);
});

test.describe("the menu, cut short", () => {
  test("REQ-MOT-07 REQ-NAV-03 Escape then the palette's keys leaves no menu under the palette, and focus goes back to Menu after it", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "A phone has no Ctrl K");
    await open(page, "/about");
    await openMenu(page);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
    await page.keyboard.press("Control+k");
    await expect(paletteDialog(page)).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('[data-part="menu"]')).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(paletteDialog(page)).toBeHidden();
    await expect(menuButton(page)).toBeFocused();
  });

  test("REQ-MOT-07 REQ-A11Y-04 Calm pressed inside the open menu never dims it", async ({
    page,
  }) => {
    await open(page, "/about");
    const dialog = await openMenu(page);
    await dialog.evaluate((menu) => {
      const seen: number[] = [];
      Object.defineProperty(window, "__opacity", { value: seen });
      const tick = () => {
        seen.push(Number(getComputedStyle(menu).opacity));
        if (menu.isConnected) requestAnimationFrame(tick);
      };
      tick();
    });
    const calm = dialog.getByRole("switch", { name: /calm/i });
    await waitForHandlers(calm);
    await calm.click();
    await expect(page.locator("html")).toHaveAttribute("data-calm", "");
    await page.waitForTimeout(700);
    const seen = await page.evaluate(
      () => (window as Window & { __opacity?: number[] }).__opacity ?? [],
    );
    expect(seen.length, "frames").toBeGreaterThan(5);
    expect(Math.min(...seen), "the menu's lowest strength").toBe(1);
  });

  test("REQ-MOT-07 a menu shut while it was still opening goes back from there: no frame of it whole and black, and no part brighter than it was", async ({
    page,
  }) => {
    await open(page, "/about");
    // Its code first, so the open below starts at once.
    await openMenu(page);
    await page.keyboard.press("Escape");
    await expect(menuDialog(page)).toBeHidden();
    await expect(page.locator('[data-part="menu"]')).toHaveCount(0);

    await page.evaluate(() => {
      type Frame = { state: string; black: boolean; parts: number };
      const frames: Frame[] = [];
      Object.defineProperty(window, "__frames", { value: frames });
      const started = performance.now();
      let shut = false;
      const tick = () => {
        const menu = document.querySelector<HTMLElement>('[data-part="menu"]');
        if (menu !== null) {
          const parts = [
            ...menu.querySelectorAll(
              '[data-sweep-part="part"], [data-sweep-part="row"]',
            ),
          ].map((part) => Number(getComputedStyle(part).opacity));
          frames.push({
            state: menu.dataset.state ?? "",
            black:
              getComputedStyle(menu).backgroundColor !== "rgba(0, 0, 0, 0)",
            parts: parts.reduce((sum, part) => sum + part, 0),
          });
          // Shut from inside the page, after a few frames of its opening,
          // so a slow machine shuts it part way too.
          if (!shut && frames.length === 8) {
            shut = true;
            document.activeElement?.dispatchEvent(
              new KeyboardEvent("keydown", {
                key: "Escape",
                bubbles: true,
                cancelable: true,
              }),
            );
          }
        }
        if (performance.now() - started < 6_000) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await menuButton(page).click();
    await expect
      .poll(
        () =>
          page.evaluate(
            () =>
              (
                window as Window & { __frames?: { state: string }[] }
              ).__frames?.some(({ state }) => state === "closed") ?? false,
          ),
        { message: "it shut" },
      )
      .toBe(true);
    await expect(page.locator('[data-part="menu"]')).toHaveCount(0);
    const frames = await page.evaluate(
      () =>
        (
          window as Window & {
            __frames?: { state: string; black: boolean; parts: number }[];
          }
        ).__frames ?? [],
    );
    const opening = frames.filter(({ state }) => state === "open").at(-1);
    const closing = frames.filter(({ state }) => state === "closed");
    expect(opening?.black, "shut while the dots still drew it").toBe(false);
    expect(closing.length).toBeGreaterThan(0);
    expect(closing.filter(({ black }) => black)).toEqual([]);
    expect(
      Math.max(...closing.map(({ parts }) => parts)),
      "the parts never come up again",
    ).toBeLessThanOrEqual((opening?.parts ?? 0) + 0.5);
  });

  test("REQ-MOT-07 REQ-NAV-02 the browser's back with the menu open lands where the page was left", async ({
    page,
    isMobile,
  }) => {
    await open(page, "/work/coup-online");
    const next = page.locator("footer").getByRole("link", { name: "About" });
    await next.scrollIntoViewIfNeeded();
    await waitForHandlers(next);
    const left = await page.evaluate(() => window.scrollY);
    await next.click();
    await page.waitForURL((url) => url.pathname === "/about");
    await openMenu(page);
    await page.evaluate(() => window.history.back());
    await page.waitForURL((url) => url.pathname === "/work/coup-online");
    await expect(page.locator('[data-part="menu"]')).toHaveCount(0);
    await page.waitForTimeout(500);
    const back = await page.evaluate(() => window.scrollY);
    expect(left, "left far down the page").toBeGreaterThan(1_000);
    // A phone's reveals and pictures may settle a few pixels apart.
    expect(Math.abs(back - left)).toBeLessThan(isMobile ? 60 : 5);
  });

  test("REQ-MOT-07 REQ-PERF-03 the light moving over the menu's rows counts as no layout shift", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "The light follows a pointer");
    await open(page, "/about");
    const dialog = await openMenu(page);
    const rows = dialog.locator('[data-part="menu-row"]');
    const band = dialog.locator('[data-part="menu-band"]');
    // Past the half second in which a press excuses a shift.
    await page.waitForTimeout(700);
    await watchShifts(page);
    const places = new Set<string>();
    for (const row of await rows.all()) {
      await row.hover();
      await page.waitForTimeout(450);
      places.add(await css(band, "transform"));
    }
    expect(places.size, "the light went to every row").toBe(await rows.count());
    expect(await readShifts(page)).toEqual([]);
  });
});

test.describe("the scroll rail", () => {
  const barWidth = (page: Page) => css(page.locator("html"), "scrollbar-width");

  test("REQ-MOT-08 REQ-CNT-01 the native bar gives way to the rail on a fine pointer alone: kept on a phone and in a contrast theme", async ({
    page,
    isMobile,
  }) => {
    await withoutLoader(page);
    await page.goto("/about", { waitUntil: "commit" });
    await page.locator("main h1").waitFor();
    expect(await barWidth(page), "from the first paint").toBe(
      isMobile ? "auto" : "none",
    );
    await waitForHydration(page);
    await revealsReady(page);
    const rail = page.locator(RAIL);
    if (isMobile) {
      await expect(rail).toHaveCount(0);
      return;
    }
    await expect(rail).toBeVisible({ timeout: 15_000 });
    await page.emulateMedia({ forcedColors: "active" });
    expect(await barWidth(page), "in a contrast theme").toBe("auto");
    await expect(rail).toBeHidden();
  });

  test.describe("without JavaScript", () => {
    test.use({ javaScriptEnabled: false });

    test("REQ-MOT-08 REQ-CNT-01 the native bar stays with scripts off", async ({
      page,
    }) => {
      await page.goto("/about");
      expect(await barWidth(page)).toBe("auto");
      await expect(page.locator(RAIL)).toHaveCount(0);
    });
  });

  test("REQ-MOT-08 the rail rests at 0.42, comes up as the page moves, names its parts near the pointer, and is pressed, dragged and followed to a part", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "The rail is a fine pointer's");
    await open(page, "/work/coup-online");
    await revealsReady(page);
    const rail = page.locator(RAIL);
    await page.mouse.move(400, 400);
    await expect(rail).toHaveCSS("opacity", "0.42", { timeout: 15_000 });
    await page.mouse.wheel(0, 600);
    await expect(rail).toHaveCSS("opacity", "1");
    await expect(rail).toHaveCSS("opacity", "0.42", { timeout: 10_000 });

    const box = await rail.boundingBox();
    if (box === null) throw new Error("The rail has no box");
    const x = box.x + box.width - 8;
    const scrollY = () => page.evaluate(() => window.scrollY);

    // A press low on the track goes down the page.
    const before = await scrollY();
    await page.mouse.move(x, box.y + box.height * 0.7);
    await expect(rail).toHaveAttribute("data-hover", "");
    const labels = rail.locator('[data-rail-piece="label"]');
    await expect(labels.first()).toHaveCSS("opacity", "1");
    expect(await labels.count(), "named parts").toBeGreaterThan(4);
    await page.mouse.down();
    await page.mouse.up();
    await expect.poll(scrollY).toBeGreaterThan(before + 500);

    // The thumb dragged to the top brings the page to its top.
    const thumb = await rail.locator(THUMB).boundingBox();
    if (thumb === null) throw new Error("The thumb has no box");
    await page.mouse.move(x, thumb.y + thumb.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, box.y + 40, { steps: 5 });
    await page.mouse.move(x, box.y - 60, { steps: 5 });
    await expect.poll(scrollY).toBe(0);
    await page.mouse.up();

    // A name goes to its part.
    await page.mouse.move(x, box.y + box.height / 2);
    const last = labels.nth(3);
    const name = await last.textContent();
    await expect(last).toHaveCSS("pointer-events", "auto");
    await last.click();
    const part = page.locator(`[data-rail-part="${name}"]`).first();
    await expect
      .poll(async () => Math.abs((await part.boundingBox())?.y ?? 9_999), {
        message: `${name} comes up`,
      })
      .toBeLessThan(200);
  });

  test("REQ-MOT-08 over the held field chapter the hidden rail's names take no press: the page stays where it is", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "The rail is a fine pointer's");
    await asTier3(page);
    await open(page, "/");
    const rail = page.locator(RAIL);
    await expect(rail).toBeVisible({ timeout: 15_000 });
    await page.mouse.move(400, 400);
    // The middle of the chapter, where its screen is held.
    await page.locator("#field").evaluate((field) => {
      const { top, height } = field.getBoundingClientRect();
      window.scrollTo({
        top: top + window.scrollY + (height - window.innerHeight) / 2,
        behavior: "instant",
      });
    });
    await expect(rail).toHaveAttribute("data-held", "");
    await expect(rail).toHaveCSS("opacity", "0", { timeout: 10_000 });
    const label = rail.locator('[data-rail-piece="label"]').last();
    const box = await label.boundingBox();
    if (box === null) throw new Error("The name has no box");
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const held = await page.evaluate(() => window.scrollY);
    // In from the edge, the way a pointer brings the names up elsewhere.
    await page.mouse.move(1_270, y, { steps: 5 });
    await page.mouse.move(x, y, { steps: 6 });
    await expect(label).toHaveCSS("pointer-events", "none");
    await page.mouse.click(x, y);
    // A press on a name glides away within this.
    await page.waitForTimeout(1_000);
    expect(await page.evaluate(() => window.scrollY)).toBe(held);
  });

  test("REQ-MOT-08 REQ-LOAD-01 the rail is out of sight under the loader's cover and while a page moves", async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, "The rail is a fine pointer's");
    await open(page, "/about");
    const rail = page.locator(RAIL);
    await expect(rail).toBeVisible({ timeout: 15_000 });
    await page.evaluate(() =>
      document.documentElement.setAttribute("data-loader", "up"),
    );
    await expect(rail).toHaveCSS("opacity", "0");
    await page.evaluate(() =>
      document.documentElement.removeAttribute("data-loader"),
    );
    const during = await page.evaluate(async () => {
      const move = document.startViewTransition(() => undefined);
      await move.ready;
      const rail = document.querySelector('[data-part="scroll-rail"]');
      const opacity = rail === null ? null : getComputedStyle(rail).opacity;
      move.skipTransition();
      await move.finished;
      return opacity;
    });
    expect(during).toBe("0");
  });
});
