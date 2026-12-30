import { expect, test, type Locator, type Page } from "@playwright/test";

import { studyHref } from "../src/content";
import {
  analyticsStarted,
  asVisitor,
  CARD,
  CARD_KEEP,
  cardSettled,
  interceptAnalytics,
  type AnalyticsLog,
} from "./support/analytics";
import {
  field,
  FORM,
  formReady,
  mockContact,
  roleLabel,
  sendButton,
  stubTurnstile,
} from "./support/contact";
import {
  menuButton,
  menuDialog,
  paletteButton,
  paletteDialog,
  paletteInput,
  soundPanel,
  soundSwitch,
  soundToggle,
  waitForHandlers,
  withSoundHintSeen,
} from "./support/interface";
import { withoutLoader } from "./support/loader";
import { waitForStory } from "./support/story";
import { ENGINE_TIMEOUT_MS, waitForField } from "./support/tiers";

// How long a press takes to show, on the phone profile with the processor
// slowed four times (REQ-PERF-02). The file's name puts it in the
// phone-vitals project, after every other browser, one test at a time.
//
// A lab run has no INP of its own, which is a figure of real visits. This is
// what INP is made of: the browser's own time from each press to the next
// paint (Event Timing, in steps of 8 ms), the longest event of each press.
// Analytics and its recorder run, their requests answered here, since both
// follow every press a visitor makes.
const PRESS_LIMIT_MS = 200;
const CPU_SLOWDOWN = 4;
// For what a press set going to end before the next one starts.
const SETTLE_MS = 1500;

type PressEvent = { name: string; duration: number };
type PressWindow = Window & { __presses?: PressEvent[] };
// interactionId is not in TypeScript's DOM types.
type InteractionTiming = PerformanceEventTiming & { interactionId?: number };

async function watchPresses(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const presses: PressEvent[] = [];
    (window as PressWindow).__presses = presses;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as InteractionTiming[]) {
        if (entry.interactionId) {
          presses.push({ name: entry.name, duration: entry.duration });
        }
      }
    }).observe({
      type: "event",
      buffered: true,
      durationThreshold: 16,
    } as PerformanceObserverInit);
  });
}

async function slowDown(page: Page): Promise<void> {
  const client = await page.context().newCDPSession(page);
  await client.send("Emulation.setCPUThrottlingRate", { rate: CPU_SLOWDOWN });
}

/**
 * Presses, waits, holds the press's longest event to the limit and gives it
 * back, so a test can tell a fast press from one nothing timed.
 */
async function press(
  page: Page,
  what: string,
  act: () => Promise<void>,
): Promise<number> {
  await page.evaluate(() => {
    const { __presses } = window as PressWindow;
    if (__presses !== undefined) __presses.length = 0;
  });
  await act();
  await page.waitForTimeout(SETTLE_MS);
  const events = await page.evaluate(
    () => (window as PressWindow).__presses ?? [],
  );
  const longest = Math.max(0, ...events.map(({ duration }) => duration));
  // Events under 16 ms are not reported at all, so none is a fast press.
  const line = `press ${what} ${longest === 0 ? "under 16" : longest} ms`;
  console.log(line);
  test.info().annotations.push({ type: "press", description: line });
  expect
    .soft(longest, `REQ-PERF-02 ${what}, in ms`)
    .toBeLessThanOrEqual(PRESS_LIMIT_MS);
  return longest;
}

const tap = (target: Locator) => () => target.tap({ timeout: 15_000 });

let log: AnalyticsLog;

test.beforeEach(async ({ page, context }) => {
  test.setTimeout(ENGINE_TIMEOUT_MS + 120_000);
  await asVisitor(page);
  log = await interceptAnalytics(page);
  await stubTurnstile(context);
  await withSoundHintSeen(context);
  await mockContact(page);
  await withoutLoader(page);
  await watchPresses(page);
});

test("REQ-PERF-02 on the home page opening and closing the menu and the search, a letter in the search, both sound switches, the making-of, the form and Calm each show within 200 ms on a phone with a 4x CPU slowdown", async ({
  page,
}) => {
  await slowDown(page);
  await page.goto("/");
  await waitForField(page);
  await waitForStory(page);
  await waitForHandlers(menuButton(page));
  await analyticsStarted(page, log, { replay: true });

  const first = await press(page, "Menu, first open", tap(menuButton(page)));
  expect(first, "the browser timed the first press").toBeGreaterThan(0);
  await expect(menuDialog(page)).toBeVisible();
  await press(page, "Menu, closed by Esc", () => page.keyboard.press("Escape"));
  await expect(menuDialog(page)).toBeHidden();
  await press(page, "Menu, second open", tap(menuButton(page)));
  await expect(menuDialog(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menuDialog(page)).toBeHidden();

  await press(page, "search, first open", tap(paletteButton(page)));
  await expect(paletteDialog(page)).toBeVisible();
  await press(page, "search, a letter", () => page.keyboard.press("w"));
  await expect(paletteInput(page)).toHaveValue("w");
  await press(page, "search, Backspace", () =>
    page.keyboard.press("Backspace"),
  );
  await expect(paletteInput(page)).toHaveValue("");
  await press(page, "search, closed by Esc", () =>
    page.keyboard.press("Escape"),
  );
  await expect(paletteDialog(page)).toBeHidden();

  await press(page, "Sound, panel open", tap(soundToggle(page)));
  await expect(soundPanel(page)).toBeVisible();
  const background = soundSwitch(page, "Background");
  await press(page, "Sound, background on", tap(background));
  await expect(background).toBeChecked();
  await press(page, "Sound, background off", tap(background));
  await expect(background).not.toBeChecked();
  const ticks = soundSwitch(page, "Interface sounds");
  const ticking = await ticks.isChecked();
  await press(page, "Sound, interface sounds turned over", tap(ticks));
  await expect(ticks).toBeChecked({ checked: !ticking });
  await page.keyboard.press("Escape");

  // Past the hero, where the analytics card shows.
  await page
    .locator("#about")
    .evaluate((about) => about.scrollIntoView({ behavior: "instant" }));
  await cardSettled(page);
  await press(page, "analytics card, Close", tap(page.locator(CARD_KEEP)));
  await expect(page.locator(CARD)).toHaveCount(0);

  await page
    .locator("[data-pass-stage]")
    .evaluate((stage) =>
      stage.scrollIntoView({ block: "center", behavior: "instant" }),
    );
  await page.waitForTimeout(SETTLE_MS);
  const strip = page.locator('[data-pass-strip="density"]').getByRole("button");
  await press(page, "making-of, a strip opened", tap(strip));
  await expect(strip).toHaveAttribute("aria-expanded", "true");
  await press(page, "making-of, the strip closed", tap(strip));
  await expect(strip).toHaveAttribute("aria-expanded", "false");
  const name = page.locator('[data-pass-name="glow"]');
  await press(page, "making-of, a pass's name", tap(name));
  await expect(name).toBeHidden();

  await formReady(page);
  await sendButton(page).scrollIntoViewIfNeeded();
  await page.waitForTimeout(SETTLE_MS);
  const role = page
    .locator(`${FORM} label`)
    .filter({ hasText: roleLabel("client") });
  await press(page, "form, a role", tap(role));
  await expect(role.locator("input")).toBeChecked();
  await press(page, "form, Send with nothing written", tap(sendButton(page)));
  await expect(field(page, "name")).toBeFocused();
  await press(page, "form, a letter", () => page.keyboard.press("h"));
  await expect(field(page, "name")).toHaveValue("h");

  const calm = page
    .getByRole("contentinfo")
    .getByRole("switch", { name: /calm/i });
  await calm.scrollIntoViewIfNeeded();
  // Calm swings from press to press more than the others, so it is pressed on
  // and off three times.
  for (const turn of [1, 2, 3]) {
    await press(page, `Calm on, ${turn}`, tap(calm));
    await expect(calm).toBeChecked();
    await press(page, `Calm off, ${turn}`, tap(calm));
    await expect(calm).not.toBeChecked();
  }
});

test("REQ-PERF-02 a link to another page and Turn off show within 200 ms on a phone with a 4x CPU slowdown", async ({
  page,
}) => {
  await slowDown(page);
  await page.goto("/work");
  await waitForHandlers(menuButton(page));
  await cardSettled(page);
  await analyticsStarted(page, log, { replay: true });

  const study = page.locator(
    `main a[href="${studyHref("coup-online")}"]:visible`,
  );
  await study.first().scrollIntoViewIfNeeded();
  const first = await press(
    page,
    "a study's link on /work",
    tap(study.first()),
  );
  expect(first, "the browser timed the first press").toBeGreaterThan(0);
  await expect(page).toHaveURL(studyHref("coup-online"));
  await page.waitForTimeout(SETTLE_MS);

  await press(
    page,
    "analytics card, Turn off",
    tap(page.locator('[data-part="consent-turn-off"]')),
  );
  await expect(page.locator(CARD)).toHaveCount(0);
});
