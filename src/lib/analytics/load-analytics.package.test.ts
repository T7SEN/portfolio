import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { ConsentSnapshot, ConsentStore } from "./consent-store";
import { createAnalytics, type PosthogLike } from "./load-analytics";

// These tests run the pinned package itself, not a fake, because the
// opt-out leans on two things only the package can prove: that events wait
// in lists under these names, and that the package would still send them
// after an opt-out if the lists were left alone. A pin refresh that renames
// either list fails here. Nothing leaves the machine: every transport is
// replaced before the package is imported.

const EU_HOST = "https://eu.i.posthog.com";
// The package's batch time (request-queue.js, DEFAULT_FLUSH_INTERVAL_MS),
// and a wait well past it and past the retry list's poll.
const BATCH_MS = 3000;
const LONG_WAIT_MS = 20_000;

type Queue = { _queue: unknown[] };

function consentOn() {
  let snapshot: ConsentSnapshot = {
    analytics: "on",
    reason: null,
    cardSeen: true,
  };
  const listeners = new Set<() => void>();
  const store: ConsentStore = {
    getSnapshot: () => snapshot,
    getServerSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    optOut() {
      snapshot = { analytics: "off", reason: "chosen", cardSeen: true };
      for (const listener of [...listeners]) listener();
    },
    optIn: () => undefined,
    dismissCard: () => undefined,
  };
  return store;
}

describe("the opt-out against the pinned package", () => {
  const requests: string[] = [];
  const ingestion = () =>
    requests.filter((url) => url.startsWith(`${EU_HOST}/`));
  let posthog: PosthogLike;
  // What the faked service answers: 500 makes the package keep the request
  // for a retry.
  let status = 200;

  beforeAll(async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: unknown) => {
        requests.push(String(url));
        return new Response("{}", {
          status,
          headers: { "content-type": "application/json" },
        });
      }),
    );
    Object.defineProperty(window.navigator, "sendBeacon", {
      configurable: true,
      value: vi.fn((url: unknown) => {
        requests.push(String(url));
        return true;
      }),
    });
    vi.spyOn(XMLHttpRequest.prototype, "open").mockImplementation(
      (_method: string, url: string | URL) => {
        requests.push(String(url));
      },
    );
    vi.spyOn(XMLHttpRequest.prototype, "send").mockImplementation(() => {});
    // jsdom names itself in the user agent, and the package drops events
    // from anything that does not look like a visitor's browser.
    Object.defineProperty(window.navigator, "userAgent", {
      configurable: true,
      value:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36",
    });
    ({ default: posthog } = await import("posthog-js/dist/module.no-external"));
  });

  afterAll(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it("REQ-PRIV-01 nothing still queued is sent after the opt-out: past the batch time, on retry and as the page closes", async () => {
    const consent = consentOn();
    const analytics = createAnalytics({
      consent,
      env: () => ({ key: "placeholder-key", host: EU_HOST }),
      loadPosthog: async () => posthog,
    });
    const client = await analytics.start();
    const requestQueue = posthog._requestQueue as Queue;
    const retryQueue = posthog._retryQueue as Queue;
    // The names the opt-out reaches for exist in this version.
    expect(Array.isArray(requestQueue._queue)).toBe(true);
    expect(Array.isArray(retryQueue._queue)).toBe(true);

    // The control: left alone, a queued event is sent at the batch time, so
    // this test can see a send when one happens.
    client.capture("control_event");
    expect(requestQueue._queue.length).toBeGreaterThan(0);
    await vi.advanceTimersByTimeAsync(BATCH_MS + 500);
    expect(ingestion().length).toBeGreaterThan(0);
    expect(requestQueue._queue).toHaveLength(0);

    // A request the service refused, waiting for its retry.
    status = 500;
    client.capture("refused_by_the_service");
    await vi.advanceTimersByTimeAsync(BATCH_MS + 500);
    expect(retryQueue._queue.length).toBeGreaterThan(0);
    status = 200;

    // An event captured in the seconds before the opt-out.
    client.capture("just_before_the_opt_out");
    expect(requestQueue._queue.length).toBeGreaterThan(0);
    requests.length = 0;

    consent.optOut();

    expect(posthog.has_opted_out_capturing()).toBe(true);
    expect(requestQueue._queue).toHaveLength(0);
    expect(retryQueue._queue).toHaveLength(0);
    client.capture("after_the_opt_out");
    posthog.capture("straight_to_the_library");
    expect(requestQueue._queue).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(LONG_WAIT_MS);
    window.dispatchEvent(new Event("pagehide"));
    window.dispatchEvent(new Event("unload"));
    await vi.advanceTimersByTimeAsync(LONG_WAIT_MS);

    expect(requests).toEqual([]);
    analytics.dispose();
  });

  it("REQ-PRIV-01 the package alone would send a queued event after its own opt-out, which is why the lists are emptied", async () => {
    // The same instance, opted back in by hand, with no help from the site.
    posthog.opt_in_capturing({ captureEventName: false });
    await vi.advanceTimersByTimeAsync(LONG_WAIT_MS);
    posthog.capture("queued_by_the_package");
    requests.length = 0;

    posthog.opt_out_capturing();
    await vi.advanceTimersByTimeAsync(BATCH_MS + 500);

    expect(ingestion().length).toBeGreaterThan(0);
  });
});
