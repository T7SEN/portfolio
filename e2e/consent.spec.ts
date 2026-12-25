import { expect, test, type Locator, type Page } from "@playwright/test";

import { firstLoadScripts } from "../scripts/budget-lib.mjs";
import { LOADER_ATTRIBUTE } from "../src/components/loader/loader-config";
import { consentCopy } from "../src/content/consent";
import { contactFormCopy } from "../src/content/contact-form";
import { heroCopy, STATIC_TIER } from "../src/content/hero";
import { pages } from "../src/content/pages";
import {
  RENDERER_FAILED_EVENT,
  TIER_CHOSEN_EVENT,
} from "../src/lib/analytics/engine-events";
import {
  analyticsChunks,
  analyticsStarted,
  ANALYTICS_START_MS,
  asVisitor,
  callsAfterOptOut,
  CARD,
  CARD_KEEP,
  CARD_STATUS,
  CARD_TURN_OFF,
  cardSettled,
  eventsIn,
  FOOTER_CONTROL,
  interceptAnalytics,
  kindsOf,
  PAST_BATCH_MS,
  recordAnalyticsCalls,
  storedChoice,
  browseFor,
  withBlockedStorage,
  withDoNotTrack,
  type AnalyticsLog,
  type AnalyticsMode,
} from "./support/analytics";
import { expectNoAxeViolations } from "./support/axe";
import {
  fillForm,
  formReady,
  mockContact,
  sendButton,
  SENT,
  stubTurnstile,
} from "./support/contact";
import {
  DIALOG_CODE_MS,
  goThroughMenu,
  menuDialog,
  openMenu,
  paletteDialog,
  paletteInput,
  paletteRow,
  transitionsDone,
  waitForHydration,
  withSoundHintSeen,
} from "./support/interface";
import {
  COVER,
  expectPageFree,
  holdEngine,
  LIFT_TIMEOUT_MS,
  reachOf,
  waitForLift,
  withoutLoader,
} from "./support/loader";
import {
  asTier3,
  collectScripts,
  ENGINE_TIMEOUT_MS,
  FIELD,
  waitForField,
  withoutAnyGpu,
} from "./support/tiers";

// Analytics and the visitor's choice on the production build, at 1280 and 375
// px (D-001: analytics run from the first load, and the card offers the way
// out). The gate's build holds a placeholder for the analytics key, so the
// library runs as in Production; every request it makes is answered by the test
// and recorded, and none leaves this machine (e2e/support/analytics.ts).

// The page of each test opens the home page with no loader cover; a tab a
// test opens for itself keeps the cover. The security check's script is a
// stand-in everywhere: no test here is about it.
test.beforeEach(async ({ page, context }) => {
  await withoutLoader(page);
  await stubTurnstile(context);
});

const HERO = heroCopy(STATIC_TIER);
const card = consentCopy.card;
const GLOW = "rgb(167, 139, 250)";

function region(page: Page): Locator {
  return page.getByRole("region", { name: card.name, exact: true });
}

function footerControl(page: Page): Locator {
  return page.locator(FOOTER_CONTROL);
}

/** The footer's switch in the state its words name. */
function footerSwitch(page: Page, state: "on" | "chosen"): Locator {
  return page.getByRole("contentinfo").getByRole("switch", {
    name: consentCopy.footer[state].status,
    exact: true,
  });
}

function afterTwoFrames(page: Page): Promise<void> {
  return page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
}

/**
 * Nothing more is sent: the requests the test has heard of stay as they are
 * while the page is used past the library's batch time, and the page itself
 * made no call after its opt-out landed.
 */
async function expectSilence(
  log: AnalyticsLog,
  tabs: readonly Page[],
  name: string,
): Promise<void> {
  const first = tabs[0];
  if (first === undefined) throw new Error("no tab to use");
  // Anything already on its way when the opt-out landed has arrived by now.
  await first.waitForTimeout(300);
  const heard = log.requests.length;
  const share = Math.ceil(PAST_BATCH_MS / tabs.length);
  for (const tab of tabs) {
    await tab.bringToFront();
    await browseFor(tab, share);
  }
  expect(
    kindsOf(log.requests.slice(heard)),
    `${name}: requests to the analytics hosts past the batch time`,
  ).toBe("none");
  for (const tab of tabs) {
    const calls = await callsAfterOptOut(tab);
    expect(calls.offAt, `${name}: the opt-out reached the page`).not.toBeNull();
    expect(calls.after, `${name}: calls made after the opt-out`).toEqual([]);
  }
}

/**
 * Events flow once analytics is on again. Turning it on sends nothing by
 * itself, so the visitor moves to another page: its page view is the event
 * looked for among the requests heard since `from`.
 */
async function expectEventsAgain(
  page: Page,
  log: AnalyticsLog,
  from: number,
): Promise<void> {
  await goThroughMenu(page, "About");
  await expect(page).toHaveURL(/\/about$/);
  await expect
    .poll(() => eventsIn(log.requests.slice(from)).map(({ event }) => event), {
      message: `a page view again (since then: ${kindsOf(log.requests.slice(from))})`,
      timeout: ANALYTICS_START_MS,
      intervals: [250],
    })
    .toContain("$pageview");
}

for (const answer of ["keep", "turn-off"] as const) {
  const turnsOff = answer === "turn-off";
  test(`REQ-PRIV-01 the card shows once, with both buttons and taking no focus; ${turnsOff ? "Turn off turns analytics off and says so" : "Close leaves analytics on"}, and the answer is remembered after a reload`, async ({
    page,
    context,
  }) => {
    await interceptAnalytics(context);
    await page.goto("/work");
    await waitForHydration(page);
    await cardSettled(page);

    // A named region with its words, the two buttons and the way to the
    // privacy page, fixed at the bottom end of the screen.
    const notice = region(page);
    await expect(notice).toBeVisible();
    await expect(notice).toBeInViewport({ ratio: 1 });
    await expect(notice).toHaveCSS("position", "fixed");
    await expect(notice).toContainText(card.label);
    const keep = notice.getByRole("button", { name: card.keep, exact: true });
    const turnOff = notice.getByRole("button", {
      name: card.turnOff,
      exact: true,
    });
    for (const button of [keep, turnOff]) {
      await expect(button).toBeVisible();
      // 36 px, above WCAG 2.5.8's 24 px: the card is a slim pill.
      const box = await button.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(36);
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(36);
    }
    await expect(
      notice.getByRole("link", { name: card.privacy.label, exact: true }),
    ).toHaveAttribute("href", card.privacy.href);
    // It arrives by itself and takes no focus.
    expect(
      await page.evaluate(() => document.activeElement === document.body),
    ).toBe(true);
    // Analytics is on before any answer, and the footer says so.
    await expect(footerSwitch(page, "on")).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(await storedChoice(page)).toEqual({ analytics: null, card: null });

    await (turnsOff ? turnOff : keep).click();
    await expect(page.locator(CARD)).toHaveCount(0);
    if (turnsOff) {
      await expect(page.locator(CARD_STATUS)).toHaveText(
        consentCopy.footer.chosen.status,
      );
      await expect(footerSwitch(page, "chosen")).toHaveAttribute(
        "aria-checked",
        "false",
      );
    } else {
      await expect(page.locator(CARD_STATUS)).toHaveText("");
      await expect(footerSwitch(page, "on")).toHaveAttribute(
        "aria-checked",
        "true",
      );
    }
    expect(await storedChoice(page)).toEqual({
      analytics: turnsOff ? "off" : null,
      card: "seen",
    });

    // Remembered: after a reload, and on another page, no card comes back.
    const scripts = collectScripts(page);
    await page.reload();
    await waitForHydration(page);
    await expect(footerControl(page)).toHaveAttribute(
      "data-state",
      turnsOff ? "chosen" : "on",
    );
    await page.waitForTimeout(1_500);
    await expect(page.locator(CARD)).toHaveCount(0);
    await goThroughMenu(page, "About");
    await expect(page).toHaveURL(/\/about$/);
    await page.waitForTimeout(500);
    await expect(page.locator(CARD)).toHaveCount(0);
    await expect(footerControl(page)).toHaveAttribute(
      "data-state",
      turnsOff ? "chosen" : "on",
    );
    if (turnsOff) {
      // Opted out, the library is not even asked for again.
      await page.waitForTimeout(1_500);
      expect(await analyticsChunks(scripts)).toEqual([]);
    }
  });
}

test("REQ-PRIV-01 after Turn off no PostHog request is made, waited past the batch time: not from the queue, not from the recorder, not on a move, a reload or a close", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  await asVisitor(context);
  await recordAnalyticsCalls(context);
  const log = await interceptAnalytics(context);
  await page.goto("/work");
  await waitForHydration(page);
  await cardSettled(page);

  // Running in full first: settings asked for, events sent, the recorder
  // sending, and more of each waiting for its batch.
  await analyticsStarted(page, log, { replay: true });
  await browseFor(page, 1_200);
  const before = eventsIn(log.requests).map(({ event }) => event);
  expect(before).toContain("$pageview");

  await page.locator(CARD_TURN_OFF).click();
  await expect(footerControl(page)).toHaveAttribute("data-state", "chosen");
  await expectSilence(log, [page], "after Turn off");
  const line = `opt-out: before it ${kindsOf(log.requests)}; events ${before.join(", ")}`;
  console.log(line);
  test.info().annotations.push({ type: "opt-out", description: line });
  const heard = log.requests.length;

  // A move inside the site, then a reload: the library is not asked for
  // again, and nothing is sent.
  await goThroughMenu(page, "About");
  await expect(page).toHaveURL(/\/about$/);
  await page.waitForTimeout(1_500);
  const scripts = collectScripts(page);
  await page.reload();
  await waitForHydration(page);
  await browseFor(page, PAST_BATCH_MS);
  expect(await analyticsChunks(scripts)).toEqual([]);
  await expect(page.locator(CARD)).toHaveCount(0);

  // As the page closes, when a library that still held events would send them.
  await page.close();
  await new Promise((resolve) => setTimeout(resolve, 1_000));
  expect(kindsOf(log.requests.slice(heard))).toBe("none");
});

test("REQ-PRIV-01 another tab stops too: Turn off in one tab reaches a second open tab, which sends nothing more", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  await asVisitor(context);
  await recordAnalyticsCalls(context);
  const log = await interceptAnalytics(context);
  await page.goto("/work");
  await waitForHydration(page);
  const other = await context.newPage();
  await other.goto("/about");
  await waitForHydration(other);

  // Both tabs running: each has sent its own events.
  const sentEvents = (tab: Page) =>
    tab.evaluate(
      () =>
        (
          window as unknown as { __analyticsCalls: { url: string }[] }
        ).__analyticsCalls.filter((call) => /\/e\/?(?:\?|$)/.test(call.url))
          .length,
    );
  for (const tab of [page, other]) {
    await tab.bringToFront();
    await expect
      .poll(
        async () => {
          await tab.mouse.move(160, 240 + Math.round(Math.random() * 80));
          return sentEvents(tab);
        },
        { timeout: ANALYTICS_START_MS, intervals: [250] },
      )
      .toBeGreaterThan(0);
  }
  await cardSettled(other);
  await expect(other.locator(CARD)).toBeVisible();

  await page.bringToFront();
  await page.locator(CARD_TURN_OFF).click();
  await expect(footerControl(page)).toHaveAttribute("data-state", "chosen");

  // The second tab hears of it: its card goes, its footer says off.
  await expect(footerControl(other)).toHaveAttribute("data-state", "chosen");
  await expect(other.locator(CARD)).toHaveCount(0);
  await expect(footerSwitch(other, "chosen")).toHaveAttribute(
    "aria-checked",
    "false",
  );
  expect(await storedChoice(other)).toEqual({ analytics: "off", card: "seen" });
  await expectSilence(log, [other, page], "after Turn off in the first tab");

  const heard = log.requests.length;
  await other.close();
  await new Promise((resolve) => setTimeout(resolve, 1_000));
  expect(kindsOf(log.requests.slice(heard))).toBe("none");
});

test("REQ-PRIV-06 after the card has closed the footer's switch turns analytics off and on again, showing its state each time", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  await asVisitor(context);
  await recordAnalyticsCalls(context);
  const log = await interceptAnalytics(context);
  await page.goto("/work");
  await waitForHydration(page);
  await page.locator(CARD_KEEP).click();
  await expect(page.locator(CARD)).toHaveCount(0);
  await analyticsStarted(page, log);

  // Off: a switch that says what it is and what a press does.
  const on = footerSwitch(page, "on");
  await expect(on).toHaveAttribute("aria-checked", "true");
  await expect(on).toHaveAccessibleDescription(consentCopy.footer.on.action);
  expect((await on.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await on.click();
  const off = footerSwitch(page, "chosen");
  await expect(off).toHaveAttribute("aria-checked", "false");
  await expect(off).toHaveAccessibleDescription(
    consentCopy.footer.chosen.action,
  );
  await expect(footerControl(page)).toHaveAttribute("data-state", "chosen");
  expect(await storedChoice(page)).toEqual({ analytics: "off", card: "seen" });
  await expectSilence(log, [page], "off from the footer");

  // On again: the choice is forgotten and events flow.
  const from = log.requests.length;
  await off.click();
  await expect(footerSwitch(page, "on")).toHaveAttribute(
    "aria-checked",
    "true",
  );
  expect(await storedChoice(page)).toEqual({ analytics: null, card: "seen" });
  await expectEventsAgain(page, log, from);
  // The card does not come back for a choice already made.
  await expect(page.locator(CARD)).toHaveCount(0);
});

test("REQ-PRIV-06 after the card has closed the palette's action turns analytics off and on again, showing its state each time", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  await asVisitor(context);
  await recordAnalyticsCalls(context);
  const log = await interceptAnalytics(context);
  await page.goto("/work");
  await waitForHydration(page);
  await page.locator(CARD_KEEP).click();
  await expect(page.locator(CARD)).toHaveCount(0);
  await analyticsStarted(page, log);

  const openPalette = async () => {
    await page.keyboard.press("Control+K");
    await expect(paletteDialog(page)).toBeVisible({ timeout: DIALOG_CODE_MS });
    await expect(paletteInput(page)).toBeFocused();
    await paletteInput(page).fill("analytics");
  };
  const { palette } = consentCopy;

  // The row is the setting "Analytics" in Settings, its state at its end,
  // the same row either way.
  await openPalette();
  const row = paletteRow(page, palette.label);
  await expect(row).toHaveAttribute("aria-selected", "true");
  await expect(row).toContainText(palette.values.on);
  await page.keyboard.press("Enter");
  // The palette stays open and says what happened.
  await expect(paletteDialog(page)).toBeVisible();
  await expect(paletteDialog(page).getByRole("status")).toHaveText(
    palette.announce.off,
  );
  await expect(row).toContainText(palette.values.chosen);
  await page.keyboard.press("Escape");
  await expect(paletteDialog(page)).toBeHidden();
  await expect(footerControl(page)).toHaveAttribute("data-state", "chosen");
  expect(await storedChoice(page)).toEqual({ analytics: "off", card: "seen" });
  await expectSilence(log, [page], "off from the palette");

  const from = log.requests.length;
  await openPalette();
  await expect(row).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(paletteDialog(page).getByRole("status")).toHaveText(
    palette.announce.on,
  );
  await expect(row).toContainText(palette.values.on);
  await page.keyboard.press("Escape");
  await expect(footerControl(page)).toHaveAttribute("data-state", "on");
  await expectEventsAgain(page, log, from);
});

for (const [mode, name] of [
  ["block", "blocked"],
  ["fail", "answered with an error"],
] as const satisfies readonly (readonly [AnalyticsMode, string])[]) {
  test(`REQ-PRIV-04 the page works with every PostHog request ${name}: the menu, the palette, the form and the opt-out, with no error thrown`, async ({
    page,
    context,
  }) => {
    test.setTimeout(120_000);
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(String(error)));
    await asVisitor(context);
    const log = await interceptAnalytics(context, { mode });
    const mock = await mockContact(page);
    await page.goto("/contact");
    await waitForHydration(page);
    await cardSettled(page);

    // The library loads, asks, and is refused every time, batch after batch.
    await expect
      .poll(() => log.requests.length, { timeout: ANALYTICS_START_MS })
      .toBeGreaterThan(0);
    await browseFor(page, PAST_BATCH_MS);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      pages.contact.heading,
    );

    const menu = await openMenu(page);
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();

    await page.keyboard.press("Control+K");
    await expect(paletteDialog(page)).toBeVisible({ timeout: DIALOG_CODE_MS });
    await page.keyboard.press("Escape");
    await expect(paletteDialog(page)).toBeHidden();

    // The choice still works both ways, and the page says so. The card
    // gives way while the form's Send is on screen (D-200), so where it does
    // even at the page's end, the footer's switch turns analytics off.
    await page.evaluate(() =>
      window.scrollTo({ top: document.documentElement.scrollHeight }),
    );
    await afterTwoFrames(page);
    if ((await page.locator(CARD).getAttribute("data-give-way")) === null) {
      await page.locator(CARD_TURN_OFF).click();
    } else {
      await footerSwitch(page, "on").click();
    }
    await expect(footerControl(page)).toHaveAttribute("data-state", "chosen");
    await footerSwitch(page, "chosen").click();
    await expect(footerControl(page)).toHaveAttribute("data-state", "on");

    await formReady(page);
    await fillForm(page);
    await sendButton(page).click();
    await expect(page.locator(SENT)).toBeVisible();
    expect(mock.requests).toHaveLength(1);

    const line = `analytics ${name}: ${kindsOf(log.requests)}; page errors ${pageErrors.length}`;
    console.log(line);
    test.info().annotations.push({ type: "analytics", description: line });
    expect(pageErrors).toEqual([]);
  });
}

for (const path of ["/work", "/"]) {
  test(`REQ-PRIV-02 REQ-PERF-04 on ${path} no PostHog code is asked for and no PostHog request is made before first content`, async ({
    page,
    context,
  }, testInfo) => {
    test.setTimeout(ENGINE_TIMEOUT_MS + 60_000);
    await asVisitor(context);
    await recordAnalyticsCalls(context);
    const log = await interceptAnalytics(context);
    const scripts = collectScripts(page);
    await page.goto(path);
    await analyticsStarted(page, log);

    const chunks = await analyticsChunks(scripts);
    expect(chunks.length, "the library arrived").toBeGreaterThan(0);

    // None of them is a script the page's HTML asks for.
    const html = await (await page.request.get(path)).text();
    const firstLoad = firstLoadScripts(html).map(
      (src) => new URL(src, page.url()).pathname,
    );
    expect(firstLoad.length).toBeGreaterThan(0);
    for (const chunk of chunks) {
      expect(firstLoad, chunk).not.toContain(new URL(chunk).pathname);
    }

    const timing = await page.evaluate(() => {
      const paint = performance.getEntriesByName("first-contentful-paint")[0];
      return {
        firstContentfulPaint: paint?.startTime ?? null,
        resources: performance.getEntriesByType("resource").map((entry) => ({
          url: entry.name,
          startTime: entry.startTime,
        })),
        firstCall:
          (window as unknown as { __analyticsCalls: { at: number }[] })
            .__analyticsCalls[0]?.at ?? null,
      };
    });
    const starts = timing.resources
      .filter((resource) => chunks.includes(resource.url))
      .map((resource) => resource.startTime);
    expect(starts.length).toBe(chunks.length);
    const firstChunk = Math.min(...starts);
    const line =
      `analytics-order ${testInfo.project.name} ${path}: first contentful paint ` +
      `${timing.firstContentfulPaint?.toFixed(0)} ms, the library first asked for ` +
      `${firstChunk.toFixed(0)} ms, its first request ${timing.firstCall?.toFixed(0)} ms`;
    console.log(line);
    testInfo.annotations.push({ type: "analytics-order", description: line });

    expect(timing.firstContentfulPaint).not.toBeNull();
    expect(timing.firstCall).not.toBeNull();
    expect(firstChunk).toBeGreaterThan(timing.firstContentfulPaint ?? 0);
    expect(timing.firstCall ?? 0).toBeGreaterThan(firstChunk);
  });
}

for (const signal of ["dnt", "storage"] as const) {
  const name =
    signal === "dnt"
      ? "Do Not Track"
      : "a browser whose storage refuses writes";
  test(`REQ-PRIV-01 ${name}: no card, no PostHog request, and the footer and the palette say why`, async ({
    page,
    context,
  }) => {
    test.setTimeout(90_000);
    await asVisitor(context);
    if (signal === "dnt") await withDoNotTrack(context);
    else await withBlockedStorage(context);
    const log = await interceptAnalytics(context);
    const scripts = collectScripts(page);
    await page.goto("/work");
    await waitForHydration(page);
    await browseFor(page, PAST_BATCH_MS);

    // Analytics is off without a choice having been made, so there is
    // nothing to ask and nothing to press: a line that says why.
    await expect(page.locator(CARD)).toHaveCount(0);
    const control = footerControl(page);
    await expect(control).toHaveAttribute("data-state", signal);
    await expect(control).toHaveText(consentCopy.footer[signal].status);
    expect(await control.evaluate((element) => element.tagName)).toBe("P");
    await expect(
      page.getByRole("contentinfo").getByRole("switch", { name: /Analytics/ }),
    ).toHaveCount(0);

    // The library was never asked for, and nothing was sent.
    expect(kindsOf(log.requests)).toBe("none");
    expect(await analyticsChunks(scripts)).toEqual([]);

    // The palette's action shows the same state and changes nothing.
    await page.keyboard.press("Control+K");
    await expect(paletteDialog(page)).toBeVisible({ timeout: DIALOG_CODE_MS });
    await paletteInput(page).fill("analytics");
    const row = paletteDialog(page).getByRole("option", {
      name: new RegExp(`^${consentCopy.palette.label}`),
    });
    await expect(row).toContainText(consentCopy.palette.values[signal]);
    await page.keyboard.press("Enter");
    await expect(paletteDialog(page).getByRole("status")).toHaveText(
      consentCopy.palette.announce[signal],
    );
    await page.keyboard.press("Escape");
    await expect(control).toHaveAttribute("data-state", signal);
    await page.waitForTimeout(1_000);
    expect(kindsOf(log.requests)).toBe("none");
  });
}

// What the library itself adds to every event: its own names start with a
// dollar sign, and these two say which project and which browser sent it.
const LIBRARY_PROPERTIES = ["token", "distinct_id"];

function ownProperties(properties: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(properties).filter(
      ([name]) => !name.startsWith("$") && !LIBRARY_PROPERTIES.includes(name),
    ),
  );
}

test("REQ-ENG-10 a renderer that fails is sent as an event that holds only the tier, the reason and the browser family", async ({
  page,
  context,
}, testInfo) => {
  test.setTimeout(ENGINE_TIMEOUT_MS + ANALYTICS_START_MS + 60_000);
  await asVisitor(context);
  const log = await interceptAnalytics(context);
  // No WebGPU, and no canvas gives a WebGL2 context: tier 2 is tried, its
  // renderer cannot start, and the page ends on tier 3 (REQ-ENG-08).
  await withoutAnyGpu(page);
  await page.goto("/");
  expect(await waitForField(page)).toEqual({ tier: 3, reason: "no-backend" });

  const engineEvents = () =>
    eventsIn(log.requests).filter(({ event }) =>
      [TIER_CHOSEN_EVENT, RENDERER_FAILED_EVENT].includes(event),
    );
  let step = 0;
  await expect
    .poll(
      async () => {
        step += 1;
        await page.mouse.move(140 + ((step * 31) % 160), 220 + (step % 5) * 24);
        return engineEvents().map(({ event }) => event);
      },
      {
        message: `the failure's event (requests: ${kindsOf(log.requests)})`,
        timeout: ANALYTICS_START_MS,
        intervals: [250],
      },
    )
    .toContain(RENDERER_FAILED_EVENT);

  const sent = engineEvents().map(({ event, properties }) => ({
    event,
    ...ownProperties(properties),
  }));
  const line = `engine-events ${testInfo.project.name}: ${JSON.stringify(sent)}`;
  console.log(line);
  testInfo.annotations.push({ type: "engine-events", description: line });

  // The engine names a tier once its renderer has started or failed, so
  // the tier that was tried and never drew is not reported: the tier the
  // page ended on, then the failure. Three properties each, and no other of
  // the site's own.
  const fallen = { tier: 3, reason: "no-backend", browser: "chromium" };
  expect(sent).toEqual([
    { event: TIER_CHOSEN_EVENT, ...fallen },
    { event: RENDERER_FAILED_EVENT, ...fallen },
  ]);
  // Nothing of the device's graphics hardware, under any name.
  for (const { event, properties } of engineEvents()) {
    const names = Object.keys(properties).filter((name) =>
      /gpu|adapter|renderer|vendor|webgl|architecture/i.test(name),
    );
    expect(names, event).toEqual([]);
  }
});

test("REQ-ENG-10 REQ-PRIV-01 after an opt-out a renderer that fails sends nothing", async ({
  page,
  context,
}) => {
  test.setTimeout(ENGINE_TIMEOUT_MS + ANALYTICS_START_MS + 60_000);
  await asVisitor(context);
  await recordAnalyticsCalls(context);
  const log = await interceptAnalytics(context);
  await withoutAnyGpu(page);
  // The engine is held back, so its failure comes after the opt-out.
  const engine = await holdEngine(page, "hold");
  try {
    await page.goto("/");
    await waitForHydration(page);
    await analyticsStarted(page, log);
    await engine.requested;
    await expect(page.locator(FIELD)).not.toHaveAttribute("data-tier", /./);

    await footerControl(page).click();
    await expect(footerControl(page)).toHaveAttribute("data-state", "chosen");

    engine.release();
    expect(await waitForField(page)).toEqual({
      tier: 3,
      reason: "no-backend",
    });
    await expectSilence(log, [page], "a failure after the opt-out");
    expect(
      eventsIn(log.requests).filter(({ event }) =>
        [TIER_CHOSEN_EVENT, RENDERER_FAILED_EVENT].includes(event),
      ),
    ).toEqual([]);
  } finally {
    engine.release();
  }
});

test("REQ-PRIV-01 REQ-LOAD-01 the card never shows over the loader's cover and takes no focus from it or from the page", async ({
  context,
}) => {
  test.setTimeout(LIFT_TIMEOUT_MS + 60_000);
  await interceptAnalytics(context);
  // A tab of its own, whose pages keep the loader's script and its cover.
  const tab = await context.newPage();
  const engine = await holdEngine(tab, "hold");
  try {
    await tab.goto("/", { waitUntil: "domcontentloaded" });
    await expect(tab.locator(COVER)).toHaveAttribute("data-loader-owned", "");
    await waitForHydration(tab);
    await engine.requested;
    // Long past the moment the card mounts on a page with no cover.
    await tab.waitForTimeout(1_500);
    await expect(tab.locator("html")).toHaveAttribute(LOADER_ATTRIBUTE, "up");
    await expect(tab.locator(CARD)).toHaveCount(0);
    expect(
      await tab.evaluate(
        (cover) => document.activeElement?.closest(cover) !== null,
        COVER,
      ),
      "focus stays on the cover",
    ).toBe(true);

    engine.release();
    await waitForLift(tab);
    // Once the cover has gone the card is in the page, unseen at the top,
    // where it would lie over the hero's controls, and focus is the page's.
    const notice = await cardSettled(tab);
    await expect(notice).toBeHidden();
    await expectPageFree(tab);
    for (const name of [HERO.primaryAction, HERO.cornerControl]) {
      expect(
        await reachOf(tab.getByRole("link", { name, exact: true })),
        name,
      ).toEqual({ inert: false, underCover: false, hit: true });
    }

    await tab.evaluate(() =>
      window.scrollTo({ top: 600, behavior: "instant" }),
    );
    await expect(notice).toBeVisible();
    expect(
      await tab.evaluate(
        (selector) => document.activeElement?.closest(selector) ?? null,
        CARD,
      ),
      "the card took no focus as it showed",
    ).toBeNull();
  } finally {
    engine.release();
    await tab.close();
  }
});

/**
 * Scrolls the home page down in steps and reads, at each, whether the card
 * shows and whether it lies over one of the hero's controls.
 */
async function cardOverHero(page: Page) {
  const steps: { top: number; shown: boolean; over: string[] }[] = [];
  for (let top = 0; top <= 900; top += 30) {
    await page.evaluate(
      (to) => window.scrollTo({ top: to, behavior: "instant" }),
      top,
    );
    await afterTwoFrames(page);
    steps.push(
      await page.evaluate(
        ({ selector, at }) => {
          const notice = document.querySelector(selector);
          if (notice === null) throw new Error("no card in the page");
          const shown = !notice.hasAttribute("data-give-way");
          const box = notice.getBoundingClientRect();
          const over = shown
            ? [
                ...document.querySelectorAll(
                  '[data-chapter="hero"] :is(a, button)',
                ),
              ]
                .filter((control) => {
                  const rect = control.getBoundingClientRect();
                  return (
                    rect.width > 0 &&
                    rect.height > 0 &&
                    box.left < rect.right &&
                    rect.left < box.right &&
                    box.top < rect.bottom &&
                    rect.top < box.bottom
                  );
                })
                .map((control) => (control.textContent ?? "").trim())
            : [];
          return { top: at, shown, over };
        },
        { selector: CARD, at: top },
      ),
    );
  }
  return steps;
}

async function expectHeroClear(page: Page, label: string) {
  // The card's place depends on the hero's controls, not on what is drawn
  // behind them: tier 3's still keeps the GPU free for the other tests.
  await asTier3(page);
  await page.goto("/");
  await waitForHydration(page);
  const notice = await cardSettled(page);

  // At the top the card is in the page and unseen, and a pointer reaches
  // every control of the hero that is on screen.
  await expect(notice).toBeHidden();
  const hero = page.locator('section[data-chapter="hero"]');
  for (const name of [
    HERO.primaryAction,
    HERO.secondaryAction,
    HERO.cornerControl,
  ]) {
    const link = hero.getByRole("link", { name, exact: true });
    await expect(link).toBeInViewport({ ratio: 1 });
    expect(await reachOf(link), name).toEqual({
      inert: false,
      underCover: false,
      hit: true,
    });
  }

  const steps = await cardOverHero(page);
  const shownFrom = steps.find((step) => step.shown)?.top ?? null;
  const line = `card ${label}: unseen at the top, shows from a scroll of ${shownFrom} px`;
  console.log(line);
  test.info().annotations.push({ type: "card", description: line });
  expect(
    steps.filter((step) => step.over.length > 0),
    line,
  ).toEqual([]);
  // It does show once the hero's controls have scrolled clear of it.
  expect(shownFrom, line).not.toBeNull();
  await expect(notice).toBeVisible();

  // Back at the top it gives way again, and one click still reaches /work.
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await expect(notice).toBeHidden();
  await hero
    .getByRole("link", { name: HERO.primaryAction, exact: true })
    .click();
  await expect(page).toHaveURL(/\/work$/);
}

test("REQ-NAV-01 REQ-PRIV-01 on the home page the card gives way to the hero's actions, which stay clear and reachable, and shows once they have scrolled past", async ({
  page,
  context,
}, testInfo) => {
  await interceptAnalytics(context);
  const viewport = page.viewportSize();
  await expectHeroClear(
    page,
    `${testInfo.project.name} ${viewport?.width} by ${viewport?.height}`,
  );
});

for (const size of [
  { width: 375, height: 667 },
  { width: 320, height: 568 },
]) {
  test.describe(`on a ${size.width} by ${size.height} phone`, () => {
    test.use({ viewport: size });

    test(`REQ-NAV-01 REQ-PRIV-01 at ${size.width} px the card gives way to the hero's actions, which stay clear and reachable, and shows once they have scrolled past`, async ({
      page,
      context,
      isMobile,
    }) => {
      test.skip(!isMobile, "A phone's size, checked with the phone's profile.");
      await interceptAnalytics(context);
      await expectHeroClear(page, `phone ${size.width} by ${size.height}`);
    });
  });
}

type Reach = {
  givesWay: boolean;
  takesFocus: boolean;
  under: number;
  pressReachesCard: boolean;
};

// A transition that names visibility keeps a card that gives way visible to the
// browser for the 0.2 s it runs. For that long its unseen buttons take a Tab,
// then drop the focus, and a press on the hero's control under them lands on
// the card. Read from inside the page, in the turn the card arrives and on each
// of its first frames, since a test's own key press cannot be timed into that
// window.
const REACH_FRAMES = 12;

test("REQ-A11Y-02 REQ-NAV-01 at the top of the home page the unseen card is out of reach from its first moment: its buttons take no focus, a press on the hero's control under it does not land on it, and Tab passes it by", async ({
  page,
  context,
}) => {
  await interceptAnalytics(context);
  await asTier3(page);
  await page.addInitScript(
    ({ selector, frames }) => {
      const samples: Reach[] = [];
      Object.defineProperty(window, "cardReach", { value: samples });
      let isWatched = false;
      const read = () => {
        const notice = document.querySelector<HTMLElement>(selector);
        if (notice === null) return;
        const box = notice.getBoundingClientRect();
        const button = notice.querySelector("button");
        button?.focus();
        const takesFocus = document.activeElement === button;
        if (takesFocus) button?.blur();
        // A press in the middle of what the card shares with each of the
        // hero's controls: does it land on the card?
        const presses = [
          ...document.querySelectorAll('[data-chapter="hero"] :is(a, button)'),
        ].flatMap((control) => {
          const rect = control.getBoundingClientRect();
          const left = Math.max(box.left, rect.left);
          const right = Math.min(box.right, rect.right);
          const top = Math.max(box.top, rect.top);
          const bottom = Math.min(box.bottom, rect.bottom);
          if (right <= left || bottom <= top) return [];
          const hit = document.elementFromPoint(
            (left + right) / 2,
            (top + bottom) / 2,
          );
          return [hit !== null && notice.contains(hit)];
        });
        samples.push({
          givesWay: notice.hasAttribute("data-give-way"),
          takesFocus,
          under: presses.length,
          pressReachesCard: presses.some(Boolean),
        });
      };
      new MutationObserver(() => {
        if (isWatched || document.querySelector(selector) === null) return;
        isWatched = true;
        // In the same turn as the card's arrival, before any frame of it.
        read();
        // Counted in frames, not time: under the gate's load a frame can be
        // long in coming.
        let left = frames;
        const tick = () => {
          read();
          left -= 1;
          if (left > 0) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }).observe(document, { childList: true, subtree: true });
    },
    { selector: CARD, frames: REACH_FRAMES },
  );

  await page.goto("/");
  await waitForHydration(page);
  await expect(await cardSettled(page)).toBeHidden();
  const read = () =>
    page.evaluate(
      () => (window as unknown as { cardReach: Reach[] }).cardReach,
    );
  await expect
    .poll(async () => (await read()).length, { timeout: 15_000 })
    .toBe(REACH_FRAMES + 1);

  const samples = await read();
  const line = `card-reach: ${samples.length} samples from the card's arrival, ${samples[0]?.under} of the hero's controls under it`;
  console.log(line);
  test.info().annotations.push({ type: "card-reach", description: line });
  for (const sample of samples) {
    expect(sample, line).toEqual({
      givesWay: true,
      takesFocus: false,
      under: samples[0]?.under,
      pressReachesCard: false,
    });
  }
  expect(samples[0]?.under, line).toBeGreaterThan(0);

  // And by the keyboard: from the skip link, Tab goes on to the bar.
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("link", { name: "Skip to content" }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("banner").getByRole("link", { name: "T7SEN, home" }),
  ).toBeFocused();
});

for (const path of ["/work", "/contact"]) {
  test(`REQ-A11Y-02 REQ-PRIV-01 on ${path} the card's controls come after the skip link, each with a visible ring, and the card never covers the control that holds focus`, async ({
    page,
    context,
  }, testInfo) => {
    await interceptAnalytics(context);
    await page.goto(path);
    await waitForHydration(page);
    const notice = await cardSettled(page);
    // The card gives way while it would lie over the form's check and Send
    // (D-200, D-204); unseen, it is out of the Tab order too.
    const givesWay = await notice.evaluate((element) =>
      element.hasAttribute("data-give-way"),
    );
    if (givesWay) {
      await expect(notice).toHaveAttribute("data-give-way", "");
      await expect(notice).toBeHidden();
    } else {
      await expect(notice).toBeVisible();
    }

    const ring = (locator: Locator) =>
      locator.evaluate((element) => {
        const style = getComputedStyle(element);
        return {
          focused: element === document.activeElement,
          focusVisible: element.matches(":focus-visible"),
          colour: style.outlineColor,
          style: style.outlineStyle,
          width: style.outlineWidth,
        };
      });
    const banner = page.getByRole("banner");
    const cardStops = givesWay
      ? []
      : ([
          [
            "Privacy",
            notice.getByRole("link", {
              name: card.privacy.label,
              exact: true,
            }),
          ],
          [
            "Turn off",
            notice.getByRole("button", { name: card.turnOff, exact: true }),
          ],
          [
            "Close",
            notice.getByRole("button", { name: card.keep, exact: true }),
          ],
        ] as const);
    for (const [name, stop] of [
      ["skip link", page.getByRole("link", { name: "Skip to content" })],
      ...cardStops,
      ["home link", banner.getByRole("link", { name: "T7SEN, home" })],
    ] as const) {
      await page.keyboard.press("Tab");
      expect(await ring(stop), name).toEqual({
        focused: true,
        focusVisible: true,
        colour: GLOW,
        style: "solid",
        width: "2px",
      });
    }

    // On through the whole page: whatever holds focus is never under the
    // card (WCAG 2.4.11). Where the page cannot scroll a control clear, at
    // its end, the card gives way to it.
    const covered: string[] = [];
    let stops = 2 + cardStops.length;
    let wentRound = false;
    for (; stops < 150; stops += 1) {
      await page.keyboard.press("Tab");
      await afterTwoFrames(page);
      const stop = await page.evaluate((selector) => {
        const element = document.activeElement;
        if (element === null || element === document.body) return null;
        const notice = document.querySelector(selector);
        const name = `${element.tagName.toLowerCase()} ${(element.textContent ?? "").trim().slice(0, 40)}`;
        if (notice === null || notice.contains(element)) {
          return { name, covered: false };
        }
        const shown = !notice.hasAttribute("data-give-way");
        const box = notice.getBoundingClientRect();
        const rect = element.getBoundingClientRect();
        return {
          name,
          covered:
            shown &&
            rect.width > 0 &&
            rect.height > 0 &&
            box.left < rect.right &&
            rect.left < box.right &&
            box.top < rect.bottom &&
            rect.top < box.bottom,
        };
      }, CARD);
      if (stop === null) {
        wentRound = true;
        break;
      }
      if (stop.covered) covered.push(stop.name);
    }
    const line = `card-focus ${testInfo.project.name} ${path}: ${stops} stops, ${covered.length} under the card`;
    console.log(line);
    testInfo.annotations.push({ type: "card-focus", description: line });
    expect(wentRound, line).toBe(true);
    expect(covered, line).toEqual([]);
  });
}

test("REQ-NAV-01 REQ-PRIV-01 on /contact the card never lies over the form's check and Send, and is seen somewhere on the page, so the notice is not lost there (D-200, D-204)", async ({
  page,
  context,
}) => {
  await interceptAnalytics(context);
  await page.goto("/contact");
  await waitForHydration(page);
  const notice = await cardSettled(page);
  const row = page.locator("[data-contact-send-row]");
  const rootHeight = await page.evaluate(
    () => document.documentElement.scrollHeight - window.innerHeight,
  );

  let seen = false;
  for (let step = 0; step <= 6; step += 1) {
    await page.evaluate(
      (top) => window.scrollTo({ top, behavior: "instant" }),
      Math.round((rootHeight * step) / 6),
    );
    await afterTwoFrames(page);
    const shown = !(await notice.evaluate((element) =>
      element.hasAttribute("data-give-way"),
    ));
    if (!shown) continue;
    seen = true;
    const card = await notice.boundingBox();
    const send = await row.boundingBox();
    if (card === null || send === null) continue;
    const overlaps =
      card.x < send.x + send.width &&
      send.x < card.x + card.width &&
      card.y < send.y + send.height &&
      send.y < card.y + card.height;
    expect(overlaps, `step ${step}`).toBe(false);
  }
  expect(seen, "the notice shows at some scroll of /contact").toBe(true);
});

test("REQ-PRIV-01 REQ-CNT-01 a printed page leaves the unanswered card out", async ({
  page,
  context,
}) => {
  await interceptAnalytics(context);
  await page.goto("/about");
  await cardSettled(page);
  await expect(page.locator(CARD)).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(CARD)).toBeHidden();
});

test("REQ-A11Y-01 REQ-PRIV-01 the card has zero axe violations, and so has the page once it is answered", async ({
  page,
  context,
}) => {
  await interceptAnalytics(context);
  // The sound hint's fades are not this scan's to land in.
  await withSoundHintSeen(page);
  await page.goto("/work");
  await waitForHydration(page);
  const notice = await cardSettled(page);
  await expect(notice).toBeVisible();
  await transitionsDone(page);
  await expectNoAxeViolations(page);

  await page.locator(CARD_TURN_OFF).click();
  await expect(page.locator(CARD)).toHaveCount(0);
  await expect(menuDialog(page)).toHaveCount(0);
  await transitionsDone(page);
  await expectNoAxeViolations(page);
});

test("REQ-FORM-01 REQ-PRIV-01 after Send another message the card still gives way to the new form's check and Send", async ({
  page,
  context,
  isMobile,
}) => {
  // A desktop window low enough for the row to scroll down to the card.
  if (!isMobile) await page.setViewportSize({ width: 1280, height: 600 });
  await interceptAnalytics(context);
  await mockContact(page);
  await page.goto("/contact");
  await formReady(page);
  const notice = await cardSettled(page);
  await sendButton(page).scrollIntoViewIfNeeded();
  await fillForm(page);
  await sendButton(page).click();
  const sent = page.locator(SENT);
  await expect(sent).toBeVisible();
  await sent
    .getByRole("button", {
      name: contactFormCopy.sent.again,
      exact: true,
    })
    .click();
  await expect(sendButton(page)).toBeVisible();

  // The new row is scrolled to the card's own place, with the focus let go,
  // so only the row can make the card give way.
  const gap = await page.evaluate((selector) => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    const middle = (element: Element | null) => {
      if (element === null) throw new Error("not in the page");
      const box = element.getBoundingClientRect();
      return (box.top + box.bottom) / 2;
    };
    const between = () =>
      middle(document.querySelector("[data-contact-send-row]")) -
      middle(document.querySelector(selector));
    window.scrollBy({ top: between(), behavior: "instant" });
    return Math.abs(between());
  }, CARD);
  expect(gap, "the row reached the card's place").toBeLessThan(10);
  await afterTwoFrames(page);
  await expect(notice).toHaveAttribute("data-give-way", "");
  await expect(notice).toBeHidden();
});
