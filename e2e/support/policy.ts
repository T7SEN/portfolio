import { expect, type Page } from "@playwright/test";

import { consentCopy } from "../../src/content/consent";
import { contactFormCopy } from "../../src/content/contact-form";
import {
  analyticsStarted,
  CARD,
  CARD_KEEP,
  cardSettled,
  type AnalyticsLog,
} from "./analytics";
import {
  fillForm,
  formReady,
  realWidget,
  sendButton,
  SENT,
  TURNSTILE_HOST,
  WIDGET_BOX,
  WIDGET_MS,
  type ContactMock,
} from "./contact";
import {
  DIALOG_CODE_MS,
  openMenu,
  paletteButton,
  paletteDialog,
  paletteInput,
  paletteRow,
  soundPanel,
  soundSwitch,
  soundToggle,
  waitForHydration,
} from "./interface";

// The content security policy in use (REQ-SEC-02): what a page
// reports while a visitor uses everything the policy could break. Shared by
// the gate's e2e/security.spec.ts and its headed twin on the real GPU,
// e2e/headed/security.spec.ts.

export type Violation = {
  directive: string;
  blocked: string;
  source: string;
  sample: string;
};

export type PolicyWatch = {
  /** Every securitypolicyviolation of the page's own document. */
  violations: Violation[];
  /** Uncaught errors and unhandled rejections. */
  pageErrors: string[];
  /** Console errors, each with the address it came from. */
  consoleErrors: { text: string; url: string }[];
  /** Workers the page started, by address (expectWorkers). */
  workers: string[];
  /** Hosts other than the site's own that the page's own document asked. */
  outsideHosts: Set<string>;
};

// React's words for a page whose HTML and first render disagree, in the
// development build and, as numbered errors, in the production one.
const HYDRATION =
  /hydrat|did not match|Minified React error #(?:418|419|421|422|423|425)\b/i;

/**
 * The policy names no worker source, so only a file of the site itself may
 * start a worker. The loader's scene is the one that does, on a page that
 * showed the cover; nothing else on the site starts one.
 */
export function expectWorkers(
  watch: PolicyWatch,
  site: string,
  cover: boolean,
  line: string,
): void {
  const built = `${new URL(site).origin}/_next/static/`;
  const from = watch.workers.map((address) =>
    address.startsWith(built) ? built : address,
  );
  expect(from, line).toEqual(cover ? [built] : []);
}

/**
 * Watches a page from before its first script: policy violations (reported
 * to the test as they happen, so a move to another page loses none), errors,
 * workers and the hosts the page asks outside the site, whose address is
 * given (the config's baseURL). Call before page.goto.
 */
export async function watchPolicy(
  page: Page,
  site: string,
): Promise<PolicyWatch> {
  const siteOrigin = new URL(site).origin;
  const watch: PolicyWatch = {
    violations: [],
    pageErrors: [],
    consoleErrors: [],
    workers: [],
    outsideHosts: new Set(),
  };
  await page.exposeFunction("reportPolicyViolation", (violation: Violation) => {
    watch.violations.push(violation);
  });
  await page.addInitScript(() => {
    // The page's own document only: the security check's frame is
    // Cloudflare's document, under Cloudflare's own policy.
    if (window.top !== window) return;
    document.addEventListener("securitypolicyviolation", (event) => {
      void (
        window as unknown as {
          reportPolicyViolation: (violation: Violation) => Promise<void>;
        }
      ).reportPolicyViolation({
        directive: event.effectiveDirective,
        blocked: event.blockedURI,
        source: `${event.sourceFile}:${event.lineNumber}`,
        sample: event.sample,
      });
    });
  });
  page.on("pageerror", (error) => watch.pageErrors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") {
      watch.consoleErrors.push({
        text: message.text(),
        url: message.location().url,
      });
    }
  });
  page.on("worker", (worker) => watch.workers.push(worker.url()));
  page.on("request", (request) => {
    let own = false;
    try {
      own = request.frame() === page.mainFrame();
    } catch {
      // A request with no frame is not the page's own document's.
    }
    if (!own) return;
    const url = request.url();
    if (!/^https?:/.test(url)) return;
    const { origin, host } = new URL(url);
    if (origin !== siteOrigin) watch.outsideHosts.add(host);
  });
  return watch;
}

/** The console errors that say a page did not hydrate as rendered. */
export function hydrationErrors(watch: PolicyWatch): string[] {
  return [
    ...watch.pageErrors,
    ...watch.consoleErrors.map(({ text }) => text),
  ].filter((text) => HYDRATION.test(text));
}

/** The console errors that are the site's own: not from Cloudflare's frame. */
export function ownConsoleErrors(watch: PolicyWatch): string[] {
  return watch.consoleErrors
    .filter(({ url }) => !TURNSTILE_HOST.test(url))
    .map(({ text, url }) => `${text} (${url})`);
}

/** The menu: its code arrives on the first press, under the policy. */
export async function tryMenu(page: Page): Promise<void> {
  const dialog = await openMenu(page);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
}

/** The palette, to its analytics row and out again. */
export async function tryPalette(page: Page): Promise<void> {
  await waitForHydration(page);
  await paletteButton(page).click();
  await expect(paletteDialog(page)).toBeVisible({ timeout: DIALOG_CODE_MS });
  await paletteInput(page).fill("analytics");
  await expect(paletteRow(page, /^Analytics/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(paletteDialog(page)).toBeHidden();
}

/**
 * Sound: the background's recording is fetched from the site itself and
 * decoded, then the interface sounds, then both off again.
 */
export async function trySound(page: Page): Promise<string> {
  await soundToggle(page).click();
  await expect(soundPanel(page)).toBeVisible();
  const recording = page.waitForResponse(
    (response) => /\/sound\/rain-at-sea\./.test(response.url()),
    { timeout: 20_000 },
  );
  await soundSwitch(page, "Background").click();
  const got = await recording;
  await expect(soundToggle(page)).toHaveAttribute("data-sound", "on", {
    timeout: 20_000,
  });
  await soundSwitch(page, "Interface sounds").click();
  await expect(soundToggle(page)).toHaveAttribute("data-ticks", "on");
  await soundSwitch(page, "Interface sounds").click();
  await soundSwitch(page, "Background").click();
  await expect(soundToggle(page)).toHaveAttribute("data-sound", "off");
  await page.keyboard.press("Escape");
  await expect(soundPanel(page)).toBeHidden();
  return `${got.status()} ${new URL(got.url()).pathname}`;
}

/**
 * The analytics card: shown (scrolled into the clear on the home page, where
 * it gives way to the hero), then answered with Close, which leaves analytics
 * running for the rest of the sweep.
 */
export async function answerCard(page: Page): Promise<void> {
  const card = await cardSettled(page);
  // It gives way to the hero's controls and to the form's check and Send
  // (D-204): past them, at the page's end, it shows.
  if (await card.evaluate((element) => element.hasAttribute("data-give-way"))) {
    await page.evaluate(() =>
      window.scrollTo({
        top: document.documentElement.scrollHeight,
        behavior: "instant",
      }),
    );
  }
  await expect(card).toBeVisible();
  await expect(card).toContainText(consentCopy.card.label);
  await page.locator(CARD_KEEP).click();
  await expect(page.locator(CARD)).toHaveCount(0);
}

/**
 * The form with Cloudflare's own widget: its script and its frame load under
 * the policy, its token reaches the form, and the form's request, answered
 * by the test, ends in the sent state. Returns what was measured of the
 * widget.
 */
export async function sendForm(page: Page, mock: ContactMock): Promise<string> {
  const form = await formReady(page);
  await form.scrollIntoViewIfNeeded();
  await fillForm(page);
  const frame = await realWidget(page);
  const element = await frame.frameElement();
  await expect
    .poll(async () => (await element.boundingBox())?.height ?? 0, {
      message: "the security check's frame has drawn",
      timeout: WIDGET_MS,
    })
    .toBeGreaterThan(0);
  const drawn = await element.boundingBox();
  const size = await form.locator(WIDGET_BOX).getAttribute("data-size");

  // The check has passed and handed over its token: Send then goes at once,
  // where a press before it would wait 1.5 s at most and ask for the check
  // (CHECK_WAIT_MS, D-200).
  await page.waitForFunction(
    () =>
      (
        window as Window & {
          turnstile?: { getResponse?: () => string | undefined };
        }
      ).turnstile?.getResponse?.(),
    undefined,
    { timeout: WIDGET_MS },
  );

  const before = mock.requests.length;
  await sendButton(page).click();
  // The request goes with the token.
  await expect(page.locator(SENT)).toBeVisible({ timeout: 20_000 });
  await expect(page.locator(SENT)).toContainText(contactFormCopy.sent.title);
  expect(mock.requests.length).toBe(before + 1);
  return `${size} widget, frame ${Math.round(drawn?.width ?? 0)} by ${Math.round(drawn?.height ?? 0)}`;
}

/** Analytics running under the policy: its settings fetched, its events sent. */
export async function runAnalytics(
  page: Page,
  log: AnalyticsLog,
  { replay = false }: { replay?: boolean } = {},
): Promise<void> {
  await analyticsStarted(page, log, { replay });
}
