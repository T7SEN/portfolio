import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import type { ConsentSnapshot, ConsentStore } from "./consent-store";
import {
  ANALYTICS_DEFAULTS,
  REPLAY_BLOCK_CLASS,
  analyticsConfig,
  createAnalytics,
  type PosthogLike,
} from "./load-analytics";

const EU_HOST = "https://eu.i.posthog.com";
const KEY = "placeholder-key";

/** A consent store a test can flip, as an opt-out or another tab would. */
function fakeConsent(analytics: "on" | "off" = "on") {
  let snapshot: ConsentSnapshot = {
    analytics,
    reason: analytics === "on" ? null : "chosen",
    cardSeen: true,
  };
  const listeners = new Set<() => void>();
  const set = (next: ConsentSnapshot) => {
    snapshot = next;
    for (const listener of [...listeners]) listener();
  };
  const store: ConsentStore = {
    getSnapshot: () => snapshot,
    getServerSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    optOut: () => set({ analytics: "off", reason: "chosen", cardSeen: true }),
    optIn: () => set({ analytics: "on", reason: null, cardSeen: true }),
    dismissCard: () => undefined,
  };
  return {
    store,
    listeners,
    set(reason: "dnt" | "storage") {
      set({ analytics: "off", reason, cardSeen: true });
    },
  };
}

/**
 * The library as this module sees it. It keeps its own opt-out, as the real
 * one does, and holds two queues under the names the real one uses.
 */
function fakePosthog({ optedOut = false } = {}) {
  let isOptedOut = optedOut;
  const calls: string[] = [];
  const requestQueue = { _queue: [{ url: "/e/" }, { url: "/s/" }] };
  const retryQueue = { _queue: [{ url: "/e/" }] };
  const library = {
    init: vi.fn(() => {
      calls.push("init");
    }),
    capture: vi.fn(),
    opt_out_capturing: vi.fn(() => {
      calls.push("opt_out_capturing");
      isOptedOut = true;
    }),
    opt_in_capturing: vi.fn(() => {
      calls.push("opt_in_capturing");
      isOptedOut = false;
    }),
    has_opted_out_capturing: vi.fn(() => isOptedOut),
    stopSessionRecording: vi.fn(() => {
      calls.push("stopSessionRecording");
    }),
    startSessionRecording: vi.fn(() => {
      calls.push("startSessionRecording");
    }),
    _requestQueue: requestQueue,
    _retryQueue: retryQueue,
  } satisfies PosthogLike;
  return { library, calls, requestQueue, retryQueue };
}

function setup({
  consent = fakeConsent(),
  posthog = fakePosthog(),
  key = KEY as string | null,
} = {}) {
  const loadPosthog = vi.fn(async (): Promise<PosthogLike> => posthog.library);
  const analytics = createAnalytics({
    consent: consent.store,
    env: () => ({ key, host: EU_HOST }),
    loadPosthog,
  });
  return { analytics, consent, posthog, loadPosthog };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("analytics loader", () => {
  describe("config", () => {
    it("REQ-PRIV-03 config: replays mask every input", () => {
      expect(analyticsConfig(EU_HOST).session_recording?.maskAllInputs).toBe(
        true,
      );
    });

    it("REQ-PRIV-03 config: the class that blocks lines repeating typed text is the one the library reads", () => {
      const { session_recording: replay } = analyticsConfig(EU_HOST);

      expect(REPLAY_BLOCK_CLASS).toBe("ph-no-capture");
      expect(replay?.blockClass).toBe(REPLAY_BLOCK_CLASS);
      // Click capture reads this exact class name from its own code, with
      // no setting for it, so the constant must stay what the pinned
      // package looks for.
      const autocapture = readFileSync(
        join(
          process.cwd(),
          "node_modules/posthog-js/dist/module.no-external.js",
        ),
        "utf8",
      );
      expect(autocapture).toContain(`"${REPLAY_BLOCK_CLASS}"`);
    });

    it("REQ-PRIV-03 config: the field's canvas is never recorded, whatever the project's settings say", () => {
      expect(analyticsConfig(EU_HOST).session_recording?.captureCanvas).toEqual(
        { recordCanvas: false },
      );
    });

    it("REQ-PRIV-03 config: what a request carries is never recorded, whatever the project's settings say", () => {
      const { session_recording: replay } = analyticsConfig(EU_HOST);

      expect(replay?.recordHeaders).toBe(false);
      expect(replay?.recordBody).toBe(false);
    });

    it("REQ-PRIV-01 config: the EU host, the dated defaults, Do Not Track honoured and the opt-out kept in local storage", () => {
      const config = analyticsConfig(EU_HOST);

      expect(config.api_host).toBe("https://eu.i.posthog.com");
      expect(config.defaults).toBe("2026-08-30");
      expect(ANALYTICS_DEFAULTS).toBe("2026-08-30");
      expect(config.respect_dnt).toBe(true);
      expect(config.opt_out_capturing_persistence_type).toBe("localStorage");
      // The string, not an object with hash: the home page's address per
      // chapter must add no page view.
      expect(config.capture_pageview).toBe("history_change");
    });

    it("REQ-PRIV-02 config: no script is fetched from another host, and nothing the site does not use is asked for", () => {
      const config = analyticsConfig(EU_HOST);

      expect(config.disable_external_dependency_loading).toBe(true);
      expect(config.advanced_disable_feature_flags_on_first_load).toBe(true);
      expect(config.disable_surveys).toBe(true);
      expect(config.disable_product_tours).toBe(true);
      expect(config.disable_conversations).toBe(true);
    });

    it("REQ-PRIV-01 config: the dated defaults value is one the pinned package knows", () => {
      const core = readFileSync(
        join(process.cwd(), "node_modules/posthog-js/lib/src/posthog-core.js"),
        "utf8",
      );

      expect(core).toContain(`defaults >= '${ANALYTICS_DEFAULTS}'`);
    });
  });

  describe("loading", () => {
    it("REQ-PRIV-02 the library is imported only when start is called, then started once with the key and the config", async () => {
      const { analytics, posthog, loadPosthog } = setup();
      expect(loadPosthog).not.toHaveBeenCalled();

      await analytics.start();

      expect(loadPosthog).toHaveBeenCalledTimes(1);
      expect(posthog.library.init).toHaveBeenCalledTimes(1);
      expect(posthog.library.init).toHaveBeenCalledWith(
        KEY,
        analyticsConfig(EU_HOST),
      );
    });

    it("REQ-PRIV-02 this module reaches the library only through dynamic imports", () => {
      const source = readFileSync(
        join(process.cwd(), "src/lib/analytics/load-analytics.ts"),
        "utf8",
      );
      const statics = [...source.matchAll(/^import\s+(type\s+)?.*$/gm)]
        .filter((match) => match[0].includes("posthog-js"))
        .map((match) => match[1]?.trim());

      // The one static import that names the package is of a type alone.
      expect(statics).toEqual(["type"]);
      expect(source).toContain('import("posthog-js/dist/module.no-external")');
      expect(source).toContain('import("posthog-js/dist/posthog-recorder")');
    });

    it("REQ-PRIV-02 start is idempotent: twice at once and once more later give one import and one init", async () => {
      const { analytics, posthog, loadPosthog } = setup();

      const [first, second] = await Promise.all([
        analytics.start(),
        analytics.start(),
      ]);
      const third = await analytics.start();

      expect(loadPosthog).toHaveBeenCalledTimes(1);
      expect(posthog.library.init).toHaveBeenCalledTimes(1);
      expect(second).toBe(first);
      expect(third).toBe(first);
      expect(posthog.library.startSessionRecording).not.toHaveBeenCalled();
      expect(posthog.library.opt_in_capturing).not.toHaveBeenCalled();
    });

    it("REQ-PRIV-05 without a key nothing is imported, nothing is followed and events are dropped", async () => {
      const { analytics, consent, loadPosthog } = setup({ key: null });

      const client = await analytics.start();
      client.capture("anything");
      analytics.capture("anything");

      expect(loadPosthog).not.toHaveBeenCalled();
      expect(consent.listeners.size).toBe(0);
    });

    it("REQ-PRIV-01 after an opt-out before load, the library is never imported", async () => {
      const { analytics, loadPosthog } = setup({ consent: fakeConsent("off") });

      await analytics.start();

      expect(loadPosthog).not.toHaveBeenCalled();
    });

    it.each(["dnt", "storage"] as const)(
      "REQ-PRIV-01 with analytics off for %s, the library is never imported",
      async (reason) => {
        const consent = fakeConsent();
        consent.set(reason);
        const { analytics, loadPosthog } = setup({ consent });

        await analytics.start();
        analytics.capture("anything");

        expect(loadPosthog).not.toHaveBeenCalled();
      },
    );

    it("REQ-PRIV-01 an opt-out made while the chunk is on its way means the library is never started", async () => {
      const consent = fakeConsent();
      const posthog = fakePosthog();
      let arrive: (library: PosthogLike) => void = () => undefined;
      const analytics = createAnalytics({
        consent: consent.store,
        env: () => ({ key: KEY, host: EU_HOST }),
        loadPosthog: () =>
          new Promise<PosthogLike>((resolve) => {
            arrive = resolve;
          }),
      });

      const started = analytics.start();
      analytics.capture("early");
      consent.store.optOut();
      arrive(posthog.library);
      const client = await started;
      client.capture("late");

      expect(posthog.library.init).not.toHaveBeenCalled();
      expect(posthog.library.capture).not.toHaveBeenCalled();
    });
  });

  describe("failures", () => {
    it("REQ-PRIV-04 a chunk that fails to load resolves to a client that does nothing, and nothing is thrown", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const analytics = createAnalytics({
        consent: fakeConsent().store,
        env: () => ({ key: KEY, host: EU_HOST }),
        loadPosthog: () => Promise.reject(new Error("blocked")),
      });

      const client = await analytics.start();

      expect(() => client.capture("anything")).not.toThrow();
      expect(() => analytics.capture("anything")).not.toThrow();
      expect(() => analytics.stop()).not.toThrow();
      // Outside production the failure is named once, never the error.
      await analytics.start();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(
        "Analytics did not start (load-failed).",
      );
    });

    it("REQ-PRIV-04 an init that throws resolves to a client that does nothing", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const posthog = fakePosthog();
      posthog.library.init.mockImplementation(() => {
        throw new Error("init failed");
      });
      const { analytics } = setup({ posthog });

      const client = await analytics.start();
      client.capture("anything");
      analytics.capture("anything");

      expect(posthog.library.capture).not.toHaveBeenCalled();
    });

    it("REQ-PRIV-04 an env read or a consent store that throws never reaches the page", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const analytics = createAnalytics({
        consent: fakeConsent().store,
        env: () => {
          throw new Error("no env");
        },
        loadPosthog: async () => fakePosthog().library,
      });

      await expect(analytics.start()).resolves.toBeDefined();
      expect(() => analytics.capture("anything")).not.toThrow();

      const consent = fakeConsent();
      consent.store.getSnapshot = () => {
        throw new Error("no store");
      };
      const { analytics: withoutStore, loadPosthog } = setup({ consent });
      expect(() => withoutStore.capture("anything")).not.toThrow();
      const client = await withoutStore.start();
      expect(() => client.capture("anything")).not.toThrow();
      expect(() => withoutStore.stop()).not.toThrow();
      expect(loadPosthog).not.toHaveBeenCalled();
    });

    it("REQ-PRIV-04 a capture that throws inside the library is swallowed", async () => {
      const posthog = fakePosthog();
      posthog.library.capture.mockImplementation(() => {
        throw new Error("blocked");
      });
      const { analytics } = setup({ posthog });
      const client = await analytics.start();

      expect(() => client.capture("anything")).not.toThrow();
    });

    it("REQ-PRIV-04 every step of the opt-out runs even when the one before it throws", async () => {
      const posthog = fakePosthog();
      posthog.library.opt_out_capturing.mockImplementation(() => {
        throw new Error("storage");
      });
      posthog.library.stopSessionRecording.mockImplementation(() => {
        throw new Error("recorder");
      });
      const { analytics } = setup({ posthog });
      await analytics.start();

      expect(() => analytics.stop()).not.toThrow();
      expect(posthog.library.stopSessionRecording).toHaveBeenCalledTimes(1);
      expect(posthog.requestQueue._queue).toEqual([]);
      expect(posthog.retryQueue._queue).toEqual([]);
    });
  });

  describe("the opt-out's four parts", () => {
    it("REQ-PRIV-01 stop closes capture first, then stops the recorder, then drops what is queued", async () => {
      const { analytics, posthog } = setup();
      await analytics.start();
      expect(posthog.requestQueue._queue).toHaveLength(2);
      const waiting: number[] = [];
      posthog.library.stopSessionRecording.mockImplementation(() => {
        posthog.calls.push("stopSessionRecording");
        waiting.push(
          posthog.requestQueue._queue.length,
          posthog.retryQueue._queue.length,
        );
      });

      analytics.stop();

      // Still queued as the recorder stopped, since it may hand over more.
      expect(waiting).toEqual([2, 1]);

      expect(posthog.calls).toEqual([
        "init",
        "opt_out_capturing",
        "stopSessionRecording",
      ]);
      expect(posthog.requestQueue._queue).toEqual([]);
      expect(posthog.retryQueue._queue).toEqual([]);
    });

    it("REQ-PRIV-01 an opt-out in the consent store stops everything, with no call from the page", async () => {
      const { analytics, consent, posthog } = setup();
      await analytics.start();

      consent.store.optOut();

      expect(posthog.library.opt_out_capturing).toHaveBeenCalledTimes(1);
      expect(posthog.library.stopSessionRecording).toHaveBeenCalledTimes(1);
      expect(posthog.requestQueue._queue).toEqual([]);
      expect(posthog.retryQueue._queue).toEqual([]);
      analytics.capture("after");
      expect(posthog.library.capture).not.toHaveBeenCalled();
    });

    it("REQ-PRIV-01 another tab's opt-out, arriving as a storage event, stops this tab too", async () => {
      // The real store over a window whose storage another tab writes to.
      const { createConsentStore, ANALYTICS_STORAGE_KEY } =
        await import("./consent-store");
      const data = new Map<string, string>();
      const handlers = new Set<(event: StorageEvent) => void>();
      const win = {
        localStorage: {
          getItem: (key: string) => data.get(key) ?? null,
          setItem: (key: string, value: string) => void data.set(key, value),
          removeItem: (key: string) => void data.delete(key),
        },
        navigator: {},
        addEventListener: (
          _type: string,
          handler: (event: StorageEvent) => void,
        ) => void handlers.add(handler),
        removeEventListener: (
          _type: string,
          handler: (event: StorageEvent) => void,
        ) => void handlers.delete(handler),
      } as unknown as Window;
      const posthog = fakePosthog();
      const analytics = createAnalytics({
        consent: createConsentStore(win),
        env: () => ({ key: KEY, host: EU_HOST }),
        loadPosthog: async () => posthog.library,
      });
      await analytics.start();
      expect(posthog.library.opt_out_capturing).not.toHaveBeenCalled();

      data.set(ANALYTICS_STORAGE_KEY, "off");
      for (const handler of handlers) {
        handler({ key: ANALYTICS_STORAGE_KEY } as StorageEvent);
      }

      expect(posthog.library.opt_out_capturing).toHaveBeenCalledTimes(1);
      expect(posthog.library.stopSessionRecording).toHaveBeenCalledTimes(1);
      expect(posthog.requestQueue._queue).toEqual([]);

      analytics.dispose();
      expect(handlers.size).toBe(0);
    });

    it("REQ-PRIV-01 events that waited for the library are not sent after an opt-out", async () => {
      const consent = fakeConsent();
      const posthog = fakePosthog();
      let arrive: (library: PosthogLike) => void = () => undefined;
      const analytics = createAnalytics({
        consent: consent.store,
        env: () => ({ key: KEY, host: EU_HOST }),
        loadPosthog: () =>
          new Promise<PosthogLike>((resolve) => {
            arrive = resolve;
          }),
      });
      const started = analytics.start();
      analytics.capture("waiting", { tier: 2 });

      consent.store.optOut();
      consent.store.optIn();
      arrive(posthog.library);
      await started;
      await analytics.start();

      expect(posthog.library.capture).not.toHaveBeenCalled();
    });

    it("REQ-PRIV-01 stop before the library has loaded drops what waits and calls nothing", async () => {
      const { analytics, posthog } = setup();
      analytics.capture("waiting");

      analytics.stop();
      await analytics.start();

      expect(posthog.library.capture).not.toHaveBeenCalled();
      expect(posthog.library.opt_out_capturing).not.toHaveBeenCalled();
    });

    it("REQ-PRIV-01 stop is safe to call twice", async () => {
      const { analytics } = setup();
      await analytics.start();

      expect(() => {
        analytics.stop();
        analytics.stop();
      }).not.toThrow();
    });
  });

  describe("opting back in", () => {
    it("REQ-PRIV-06 an opt-in after an opt-out resumes capture and the recorder, with no opt-in event", async () => {
      const { analytics, consent, posthog, loadPosthog } = setup();
      await analytics.start();
      consent.store.optOut();

      consent.store.optIn();

      expect(posthog.library.opt_in_capturing).toHaveBeenCalledWith({
        captureEventName: false,
      });
      expect(posthog.library.startSessionRecording).toHaveBeenCalledTimes(1);
      expect(loadPosthog).toHaveBeenCalledTimes(1);
      expect(posthog.library.init).toHaveBeenCalledTimes(1);
      analytics.capture("after");
      expect(posthog.library.capture).toHaveBeenCalledWith("after", undefined);
    });

    it("REQ-PRIV-06 an opt-in on a page that never loaded the library loads it then", async () => {
      const consent = fakeConsent("off");
      const { analytics, posthog, loadPosthog } = setup({ consent });
      await analytics.start();
      expect(loadPosthog).not.toHaveBeenCalled();

      consent.store.optIn();
      await vi.waitFor(() => {
        expect(posthog.library.init).toHaveBeenCalledTimes(1);
      });

      expect(loadPosthog).toHaveBeenCalledTimes(1);
    });

    it("REQ-PRIV-06 the library's own stale opt-out, left by an earlier page, is cleared when the site's choice is on", async () => {
      const posthog = fakePosthog({ optedOut: true });
      const { analytics } = setup({ posthog });

      await analytics.start();

      expect(posthog.calls).toEqual(["init", "opt_in_capturing"]);
      expect(posthog.library.opt_in_capturing).toHaveBeenCalledWith({
        captureEventName: false,
      });
    });
  });

  describe("events", () => {
    it("REQ-ENG-10 an event asked for before the library loads is sent once it has, in order", async () => {
      const { analytics, posthog } = setup();
      analytics.capture("first", { tier: 1 });
      analytics.capture("second");

      const client = await analytics.start();
      client.capture("third");

      expect(posthog.library.capture.mock.calls).toEqual([
        ["first", { tier: 1 }],
        ["second", undefined],
        ["third", undefined],
      ]);
    });

    it("REQ-PRIV-04 a waiting event the library refuses is lost alone: the ones after it are sent and analytics starts", async () => {
      const posthog = fakePosthog();
      posthog.library.capture.mockImplementationOnce(() => {
        throw new Error("blocked");
      });
      const { analytics } = setup({ posthog });
      analytics.capture("first");
      analytics.capture("second");

      const client = await analytics.start();
      client.capture("third");

      expect(posthog.library.capture.mock.calls.map(([name]) => name)).toEqual([
        "first",
        "second",
        "third",
      ]);
    });

    it("REQ-PRIV-04 only a bounded number of events wait for the library", async () => {
      const { analytics, posthog } = setup();
      for (let index = 0; index < 50; index += 1) {
        analytics.capture(`event-${index}`);
      }

      await analytics.start();

      expect(posthog.library.capture).toHaveBeenCalledTimes(20);
    });

    it("REQ-PRIV-01 dispose stops following the consent store and forgets what waits", async () => {
      const { analytics, consent, posthog } = setup();
      await analytics.start();
      expect(consent.listeners.size).toBe(1);

      analytics.dispose();
      consent.store.optOut();

      expect(consent.listeners.size).toBe(0);
      expect(posthog.library.opt_out_capturing).not.toHaveBeenCalled();

      const early = setup();
      early.analytics.capture("before the library");
      early.analytics.dispose();
      expect(early.consent.listeners.size).toBe(0);
      await early.analytics.start();
      expect(early.posthog.calls).toContain("init");
      expect(early.posthog.library.capture).not.toHaveBeenCalled();
    });
  });
});
