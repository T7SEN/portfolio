import { gunzipSync } from "node:zlib";

import {
  expect,
  type BrowserContext,
  type Locator,
  type Page,
  type Request as TestRequest,
} from "@playwright/test";

import { POSTHOG } from "../../scripts/budget-lib.mjs";
import { POSTHOG_TEST_PLACEHOLDER } from "../../scripts/env-lib.mjs";
import {
  ANALYTICS_STORAGE_KEY,
  CARD_STORAGE_KEY,
} from "../../src/lib/analytics/consent-store";
import { scriptsHolding } from "./tiers";

// Analytics in the gate (phase P6, REQ-PRIV-01 to 06). The gate's build holds
// a placeholder for the analytics key (scripts/build-e2e.mjs), so the site's
// analytics code runs as it does in Production. Every request it makes to the
// service's hosts is answered here, by the test, and recorded: none leaves
// this machine, and no test traffic can reach the one real project
// (REQ-PRIV-05).

/** Every host of the analytics service, whatever its region or purpose. */
export const ANALYTICS_HOSTS =
  /^https?:\/\/(?:[^/]+\.)?posthog\.com(?::\d+)?\//;

/**
 * The library's batch time: captured events wait this long before they are
 * sent (posthog-js 1.447.3, lib/src/request-queue.js, DEFAULT_FLUSH_INTERVAL_MS).
 * "No request after the opt-out" means nothing once this has passed.
 */
export const BATCH_MS = 3_000;

/** Past the batch time, with room for a busy machine. */
export const PAST_BATCH_MS = BATCH_MS + 2_000;

/** The longest wait for the library's chunk, its start and its first batch. */
export const ANALYTICS_START_MS = 30_000;

export const CARD = '[data-part="consent-card"]';
export const CARD_KEEP = '[data-part="consent-keep"]';
export const CARD_TURN_OFF = '[data-part="consent-turn-off"]';
export const CARD_STATUS = '[data-part="consent-status"]';
export const FOOTER_CONTROL = 'footer [data-part="analytics-control"]';

export type AnalyticsKind = "config" | "events" | "replay" | "flags" | "other";

export type AnalyticsRequest = {
  /** When the test heard of it, on the test's clock. */
  at: number;
  method: string;
  host: string;
  path: string;
  kind: AnalyticsKind;
  /** The body as text, with a gzip body opened. */
  body: string;
};

export type CapturedEvent = {
  event: string;
  properties: Record<string, unknown>;
};

export type AnalyticsLog = {
  requests: AnalyticsRequest[];
};

/**
 * answer: each request gets what the service would give a project with
 * replays on, so the library and its recorder run in full. quiet: the same,
 * with replays off in the project's settings, so no recorder runs: for the
 * specs that are not about analytics, whose pages then carry no more than
 * they did before it. block: each fails as a content blocker fails it.
 * fail: each is answered with a 500.
 */
export type AnalyticsMode = "answer" | "quiet" | "block" | "fail";

// What the asset host answers for a project with replays on: the library
// starts its recorder only when this says so.
const REMOTE_CONFIG = {
  token: POSTHOG_TEST_PLACEHOLDER,
  supportedCompression: ["gzip", "gzip-js"],
  hasFeatureFlags: false,
  captureDeadClicks: false,
  capturePerformance: false,
  autocapture_opt_out: false,
  autocaptureExceptions: false,
  analytics: { endpoint: "/i/v0/e/" },
  elementsChainAsString: true,
  sessionRecording: {
    endpoint: "/s/",
    consoleLogRecordingEnabled: false,
    recorderVersion: "v2",
    sampleRate: null,
    minimumDurationMilliseconds: null,
    linkedFlag: null,
    networkPayloadCapture: null,
    masking: null,
    urlTriggers: [],
    urlBlocklist: [],
    eventTriggers: [],
    triggerMatchType: null,
    scriptConfig: null,
  },
  heatmaps: false,
  surveys: false,
  defaultIdentifiedOnly: true,
  siteApps: [],
};

function kindOf(path: string): AnalyticsKind {
  if (path.endsWith("/config") || path.endsWith("/config.js")) return "config";
  if (/\/s\/?$/.test(path)) return "replay";
  if (/\/flags\/?$/.test(path) || /\/decide\/?$/.test(path)) return "flags";
  if (/\/e\/?$/.test(path) || /\/batch\/?$/.test(path)) return "events";
  return "other";
}

function bodyOf(request: TestRequest): string {
  const buffer = request.postDataBuffer();
  if (buffer === null) return "";
  if (buffer[0] === 0x1f && buffer[1] === 0x8b) {
    try {
      return gunzipSync(buffer).toString("utf8");
    } catch {
      // Not gzip after all: read as sent.
    }
  }
  return buffer.toString("utf8");
}

/**
 * Takes every request to the analytics service's hosts off the network, for
 * a page or for every page of a context, and records each one. Call before
 * page.goto.
 */
export async function interceptAnalytics(
  target: Page | BrowserContext,
  { mode = "answer" }: { mode?: AnalyticsMode } = {},
): Promise<AnalyticsLog> {
  const log: AnalyticsLog = { requests: [] };
  await target.route(ANALYTICS_HOSTS, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const kind = kindOf(url.pathname);
    let body = "";
    try {
      body = bodyOf(request);
    } catch {
      // A body that cannot be read is still a request made.
    }
    log.requests.push({
      at: Date.now(),
      method: request.method(),
      host: url.host,
      path: url.pathname,
      kind,
      body,
    });
    try {
      if (mode === "block") {
        await route.abort("blockedbyclient");
        return;
      }
      const headers = {
        "access-control-allow-origin": request.headers().origin ?? "*",
        "access-control-allow-credentials": "true",
        "access-control-allow-headers": "*",
        "content-type": "application/json",
      };
      if (mode === "fail") {
        await route.fulfill({ status: 500, headers, body: "{}" });
        return;
      }
      await route.fulfill({
        status: 200,
        headers,
        body: JSON.stringify(
          kind !== "config"
            ? { status: 1 }
            : mode === "quiet"
              ? { ...REMOTE_CONFIG, sessionRecording: false }
              : REMOTE_CONFIG,
        ),
      });
    } catch {
      // The page closed while its request was being answered.
    }
  });
  return log;
}

/**
 * The library sends nothing from a browser it takes for a bot, and a browser
 * driven by a test says it is one (navigator.webdriver; isLikelyBot in the
 * library's list of blocked browsers). This makes the page a visitor's, so events
 * flow. Call before page.goto.
 */
export async function asVisitor(target: Page | BrowserContext): Promise<void> {
  await target.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "webdriver", {
      get: () => false,
      configurable: true,
    });
  });
}

/** The browser asks not to be tracked. Call before page.goto. */
export async function withDoNotTrack(
  target: Page | BrowserContext,
): Promise<void> {
  await target.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "doNotTrack", {
      get: () => "1",
      configurable: true,
    });
  });
}

/** Local storage refuses every write, as a browser that blocks it does. Call before page.goto. */
export async function withBlockedStorage(
  target: Page | BrowserContext,
): Promise<void> {
  await target.addInitScript(() => {
    Storage.prototype.setItem = function () {
      throw new DOMException("Storage is blocked.", "QuotaExceededError");
    };
  });
}

/**
 * A returning visitor who has answered the analytics card, so it never
 * shows: for specs that are not about it. It runs on every load of the
 * target, so a spec about the card's memory must not use it. Call before
 * page.goto.
 */
export async function withCardAnswered(
  target: Page | BrowserContext,
): Promise<void> {
  await target.addInitScript((key) => {
    try {
      window.localStorage.setItem(key, "seen");
    } catch {
      // A document with no storage of its own (about:blank) shows no card.
    }
  }, CARD_STORAGE_KEY);
}

type CallsWindow = Window & {
  __analyticsCalls?: { at: number; url: string; via: string }[];
  __analyticsOffAt?: number | null;
};

/**
 * Records, on the page's own clock, each call the page makes to the
 * analytics hosts (fetch, XMLHttpRequest and sendBeacon, the library's three
 * ways out) and the moment the opt-out lands: this tab's write of the
 * choice, or the storage event that brings another tab's. With both on one
 * clock, "no request after the opt-out" is exact, with no allowance for a
 * request already on its way. Call before page.goto.
 */
export async function recordAnalyticsCalls(
  target: Page | BrowserContext,
): Promise<void> {
  await target.addInitScript(
    ({ hosts, key }) => {
      const view = window as CallsWindow;
      const calls: { at: number; url: string; via: string }[] = [];
      view.__analyticsCalls = calls;
      view.__analyticsOffAt = null;
      const pattern = new RegExp(hosts);
      const note = (url: unknown, via: string) => {
        const address =
          typeof url === "string"
            ? url
            : url instanceof URL
              ? url.href
              : url instanceof Request
                ? url.url
                : "";
        if (pattern.test(address)) {
          calls.push({ at: performance.now(), url: address, via });
        }
      };
      const markOff = () => {
        view.__analyticsOffAt = performance.now();
      };

      const nativeFetch = window.fetch;
      window.fetch = function (this: unknown, ...args) {
        note(args[0], "fetch");
        return Reflect.apply(nativeFetch, window, args) as Promise<Response>;
      };
      const open = XMLHttpRequest.prototype.open;
      XMLHttpRequest.prototype.open = function (
        this: XMLHttpRequest,
        ...args: unknown[]
      ) {
        note(args[1], "xhr");
        Reflect.apply(open, this, args);
      } as typeof XMLHttpRequest.prototype.open;
      const sendData = navigator.sendBeacon?.bind(navigator);
      if (sendData !== undefined) {
        navigator.sendBeacon = (url, data) => {
          note(url, "send");
          return sendData(url, data);
        };
      }

      const setItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (
        this: Storage,
        name: string,
        value: string,
      ) {
        if (this === window.localStorage && name === key && value === "off") {
          markOff();
        }
        setItem.call(this, name, value);
      };
      // Added before any page script, so it hears the event before the
      // site's own listener acts on it.
      window.addEventListener("storage", (event) => {
        if (event.key === key && event.newValue === "off") markOff();
      });
    },
    { hosts: ANALYTICS_HOSTS.source, key: ANALYTICS_STORAGE_KEY },
  );
}

/** The calls the page made to the analytics hosts after its opt-out landed. */
export function callsAfterOptOut(
  page: Page,
): Promise<{ offAt: number | null; after: string[]; before: number }> {
  return page.evaluate(() => {
    const view = window as CallsWindow;
    const calls = view.__analyticsCalls;
    if (calls === undefined) {
      throw new Error("recordAnalyticsCalls was not called");
    }
    const offAt = view.__analyticsOffAt ?? null;
    return {
      offAt,
      after:
        offAt === null
          ? []
          : calls
              .filter((call) => call.at > offAt)
              .map(
                (call) =>
                  `${call.via} ${call.url} ${Math.round(call.at - offAt)} ms after`,
              ),
      before:
        offAt === null
          ? calls.length
          : calls.filter((call) => call.at <= offAt).length,
    };
  });
}

/** Every event in the recorded requests, in the order they were sent. */
export function eventsIn(
  requests: readonly AnalyticsRequest[],
): CapturedEvent[] {
  const events: CapturedEvent[] = [];
  for (const request of requests) {
    if (request.kind !== "events" || request.body === "") continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(request.body);
    } catch {
      throw new Error(
        `An events request to ${request.path} held a body the test cannot read`,
      );
    }
    const batch = (parsed as { batch?: unknown }).batch;
    const list = Array.isArray(parsed)
      ? parsed
      : Array.isArray(batch)
        ? batch
        : [parsed];
    for (const item of list as {
      event?: unknown;
      properties?: Record<string, unknown>;
    }[]) {
      if (typeof item?.event !== "string") continue;
      events.push({ event: item.event, properties: item.properties ?? {} });
    }
  }
  return events;
}

/** The requests as one printable line: how many of each kind. */
export function kindsOf(requests: readonly AnalyticsRequest[]): string {
  const counts = new Map<string, number>();
  for (const request of requests) {
    const key = `${request.method} ${request.path.replace(POSTHOG_TEST_PLACEHOLDER, "<key>")}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts.size === 0
    ? "none"
    : [...counts].map(([key, count]) => `${key} x${count}`).join(", ");
}

/**
 * Waits until analytics is running for the page: the library has asked for
 * its settings and has sent its first batch of events (the page view), and,
 * with replays, its recorder has sent a first piece. The pointer is moved
 * while waiting, which gives the recorder something to send.
 */
export async function analyticsStarted(
  page: Page,
  log: AnalyticsLog,
  { replay = false }: { replay?: boolean } = {},
): Promise<void> {
  const has = (kind: AnalyticsKind) =>
    log.requests.some((request) => request.kind === kind);
  let step = 0;
  await expect
    .poll(
      async () => {
        step += 1;
        await page.mouse.move(120 + ((step * 37) % 200), 200 + (step % 7) * 20);
        return has("config") && has("events") && (!replay || has("replay"));
      },
      {
        message: `analytics started (requests so far: ${kindsOf(log.requests)})`,
        timeout: ANALYTICS_START_MS,
        intervals: [250],
      },
    )
    .toBe(true);
}

/**
 * Uses the page for a while as a visitor would: the pointer moves and the
 * page scrolls a little, so a recorder that still ran would have something
 * to send and a queue that still held events would reach its batch time.
 */
export async function browseFor(page: Page, ms: number): Promise<void> {
  const until = Date.now() + ms;
  let step = 0;
  while (Date.now() < until) {
    step += 1;
    await page.mouse.move(100 + ((step * 37) % 160), 180 + ((step * 53) % 240));
    if (step % 4 === 0) await page.mouse.wheel(0, step % 8 === 0 ? -80 : 80);
    await page.waitForTimeout(200);
  }
}

// What the browser says of a response whose document the page has since left.
const BODY_GONE = /No resource with given identifier|navigated away/i;

/**
 * The script responses that hold the analytics library, by what its code
 * holds. A collector started just before a reload can catch a late script of
 * the page being left, whose body the browser no longer keeps: that script
 * belongs to the old page, not to the one being checked, so it is passed
 * over. Any other failure to read a script is an error.
 */
export async function analyticsChunks(
  scripts: Parameters<typeof scriptsHolding>[0],
): Promise<string[]> {
  const urls: string[] = [];
  for (const response of scripts) {
    try {
      urls.push(...(await scriptsHolding([response], POSTHOG)));
    } catch (error) {
      if (!BODY_GONE.test(String(error))) throw error;
    }
  }
  return urls;
}

/**
 * The analytics card, once it is in the page and has settled: shown and
 * faded in, or giving way and unseen (over the hero's controls). A scan or a
 * screenshot taken sooner catches its words partway through their fade.
 */
export async function cardSettled(page: Page): Promise<Locator> {
  const card = page.locator(CARD);
  await card.waitFor({ state: "attached" });
  await expect
    .poll(() =>
      card.evaluate((element) => {
        const running = element
          .getAnimations({ subtree: true })
          .filter((animation) => animation.playState !== "finished").length;
        const style = getComputedStyle(element);
        const givesWay = element.hasAttribute("data-give-way");
        return running === 0 && (givesWay || style.opacity === "1");
      }),
    )
    .toBe(true);
  return card;
}

/** What the browser holds of the visitor's choice. */
export function storedChoice(
  page: Page,
): Promise<{ analytics: string | null; card: string | null }> {
  return page.evaluate(
    ([analytics, card]) => ({
      analytics: window.localStorage.getItem(analytics),
      card: window.localStorage.getItem(card),
    }),
    [ANALYTICS_STORAGE_KEY, CARD_STORAGE_KEY] as const,
  );
}
