import type { PostHogConfig } from "posthog-js/dist/module.no-external";

import { consentStore, type ConsentStore } from "./consent-store";
import { readAnalyticsEnv, type AnalyticsEnv } from "./public-env";

// The analytics library loads only through loadPosthog below, by dynamic
// import, and only when the caller says first content is on screen
// (REQ-PRIV-02). This module itself is small and safe in a first load: it
// holds the consent checks, the settings and the opt-out's steps.

/**
 * The class that keeps an element out of session replays and out of click
 * capture. Every line that repeats what a visitor typed carries it (the
 * contact form's sent state among them), because replays mask inputs but
 * not text. The library reads this exact name for click capture, so it is
 * not ours to rename.
 */
export const REPLAY_BLOCK_CLASS = "ph-no-capture";

/** Pinned so a later library version cannot change what is captured. */
export const ANALYTICS_DEFAULTS = "2026-08-30";

// Events asked for before the library has loaded wait here, and only this
// many: the engine sends a handful a page load.
const PENDING_LIMIT = 20;

export type AnalyticsProperties = Record<string, string | number | boolean>;

/** What the rest of the site may do with analytics: send one event. */
export type AnalyticsClient = {
  capture(event: string, properties?: AnalyticsProperties): void;
};

/** The part of the library this module uses, and all a test must fake. */
export type PosthogLike = {
  init(token: string, config: Partial<PostHogConfig>): unknown;
  capture(event: string, properties?: AnalyticsProperties): unknown;
  opt_out_capturing(): void;
  opt_in_capturing(options?: { captureEventName?: false }): void;
  has_opted_out_capturing(): boolean;
  stopSessionRecording(): void;
  startSessionRecording(): void;
  _requestQueue?: unknown;
  _retryQueue?: unknown;
};

/**
 * The one seam for the library, which tests replace. Two entries of the
 * package, loaded together: the build that cannot fetch scripts from
 * another host, and the replay recorder, which registers itself on import.
 * So the recorder arrives in the site's own late chunk and no script is
 * requested from the library's asset host.
 */
export async function loadPosthog(): Promise<PosthogLike> {
  const [{ default: posthog }] = await Promise.all([
    import("posthog-js/dist/module.no-external"),
    import("posthog-js/dist/posthog-recorder"),
  ]);
  return posthog;
}

export function analyticsConfig(host: string): Partial<PostHogConfig> {
  return {
    api_host: host,
    defaults: ANALYTICS_DEFAULTS,
    // The page view of the page init runs on, then one for each change of
    // path. Left to the dated defaults; named here so a test holds it.
    capture_pageview: "history_change",
    respect_dnt: true,
    opt_out_capturing_persistence_type: "localStorage",
    // This build has no script loader; the setting says so twice.
    disable_external_dependency_loading: true,
    // The site uses none of these, and each would ask the service for more.
    advanced_disable_feature_flags_on_first_load: true,
    disable_surveys: true,
    disable_product_tours: true,
    disable_conversations: true,
    session_recording: {
      maskAllInputs: true,
      blockClass: REPLAY_BLOCK_CLASS,
      // The field is a canvas the size of the page: recording it costs
      // frame time, so it stays off whatever the project's settings say.
      captureCanvas: { recordCanvas: false },
      // A replay lists each request's address and timing. What a request
      // carries, a message sent from the form included, stays out whatever
      // the project's settings say, as the privacy page promises.
      recordHeaders: false,
      recordBody: false,
    },
  };
}

const NO_OP: AnalyticsClient = Object.freeze({
  capture() {},
});

export type AnalyticsOptions = {
  consent?: ConsentStore;
  env?: () => AnalyticsEnv;
  loadPosthog?: () => Promise<PosthogLike>;
};

export type Analytics = {
  /**
   * Loads and starts the library, once. Does nothing without a key or
   * while analytics are off, and never rejects: any failure resolves to a
   * client that does nothing (REQ-PRIV-04). From the first call on it
   * follows the consent store: an opt-out, from this tab or another, stops
   * everything; an opt-in starts or resumes it.
   */
  start(): Promise<AnalyticsClient>;
  /** The opt-out's steps, safe to call at any time and more than once. */
  stop(): void;
  /**
   * Sends one event, or keeps it until the library has loaded. Dropped
   * without a key, while analytics are off, and by stop().
   */
  capture(event: string, properties?: AnalyticsProperties): void;
  /** Stops following the consent store and forgets what is waiting. */
  dispose(): void;
};

function emptyQueue(holder: unknown) {
  if (typeof holder !== "object" || holder === null) return;
  const queue = holder as { _queue?: unknown };
  if (Array.isArray(queue._queue)) queue._queue = [];
}

export function createAnalytics({
  consent = consentStore,
  env = readAnalyticsEnv,
  loadPosthog: load = loadPosthog,
}: AnalyticsOptions = {}): Analytics {
  let posthog: PosthogLike | null = null;
  let loading: Promise<AnalyticsClient> | null = null;
  let unsubscribe: (() => void) | null = null;
  let wasOn = false;
  let isStopped = false;
  // The caller has said first content is on screen, by calling start.
  let isWanted = false;
  let hasReported = false;
  const pending: { event: string; properties?: AnalyticsProperties }[] = [];

  function isOn() {
    return consent.getSnapshot().analytics === "on";
  }

  function report(code: string) {
    if (hasReported || process.env.NODE_ENV === "production") return;
    hasReported = true;
    console.warn(`Analytics did not start (${code}).`);
  }

  function send(event: string, properties?: AnalyticsProperties) {
    try {
      posthog?.capture(event, properties);
    } catch {
      // A capture that fails is lost, never thrown into the page.
    }
  }

  function capture(event: string, properties?: AnalyticsProperties) {
    try {
      if (env().key === null || !isOn()) return;
      if (posthog !== null) send(event, properties);
      else if (pending.length < PENDING_LIMIT) {
        // Followed from here, so an opt-out made before the library has
        // loaded still empties the list.
        follow();
        pending.push({ event, properties });
      }
    } catch {
      // As above.
    }
  }

  const client: AnalyticsClient = Object.freeze({ capture });

  function stop() {
    // Nothing that waited for the library is sent after an opt-out.
    pending.length = 0;
    const library = posthog;
    if (library === null) return;
    isStopped = true;
    // First the gate: from here the library refuses every new event,
    // whatever the recorder hands it while it stops.
    try {
      library.opt_out_capturing();
    } catch {
      // Each step runs whether or not the one before it worked.
    }
    try {
      library.stopSessionRecording();
    } catch {
      // As above.
    }
    // Last, what was captured in the seconds before the opt-out and still
    // waits for its batch, or for a retry. The library would send both
    // later, and again as the page closes, so both lists are emptied.
    try {
      emptyQueue(library._requestQueue);
      emptyQueue(library._retryQueue);
    } catch {
      // As above.
    }
  }

  function resume(library: PosthogLike) {
    if (!isStopped) return;
    isStopped = false;
    // The library keeps its own record of an opt-out, which outlives ours
    // when the visitor opts back in.
    if (library.has_opted_out_capturing()) {
      library.opt_in_capturing({ captureEventName: false });
    }
    library.startSessionRecording();
  }

  async function begin(key: string, host: string): Promise<AnalyticsClient> {
    try {
      const library = await load();
      // The visitor may have opted out while the chunk was on its way.
      if (!isOn()) return NO_OP;
      library.init(key, analyticsConfig(host));
      posthog = library;
      if (library.has_opted_out_capturing()) {
        library.opt_in_capturing({ captureEventName: false });
      }
      for (const { event, properties } of pending.splice(0)) {
        send(event, properties);
      }
      return client;
    } catch {
      report("load-failed");
      return NO_OP;
    } finally {
      loading = null;
    }
  }

  function startNow(): Promise<AnalyticsClient> {
    const { key, host } = env();
    if (key === null || !isOn()) return Promise.resolve(NO_OP);
    if (posthog !== null) {
      resume(posthog);
      return Promise.resolve(client);
    }
    loading ??= begin(key, host);
    return loading;
  }

  function onConsent() {
    const on = isOn();
    if (on === wasOn) return;
    wasOn = on;
    // An opt-in loads the library only once the caller has asked for it.
    if (!on) stop();
    else if (isWanted) void start();
  }

  function follow() {
    if (unsubscribe !== null) return;
    // Subscribed before the read, so a choice made in another tab while
    // nobody listened counts.
    unsubscribe = consent.subscribe(onConsent);
    wasOn = isOn();
  }

  function start(): Promise<AnalyticsClient> {
    try {
      isWanted = true;
      // Without a key there is nothing to stop later, so nothing to follow.
      if (env().key !== null) follow();
      return startNow();
    } catch {
      report("start-failed");
      return Promise.resolve(NO_OP);
    }
  }

  return {
    start,
    stop() {
      try {
        stop();
      } catch {
        // The opt-out never throws into the page.
      }
    },
    capture,
    dispose() {
      unsubscribe?.();
      unsubscribe = null;
      pending.length = 0;
    },
  };
}

const analytics = createAnalytics();

/**
 * Loads and starts analytics. The caller decides when first content is on
 * screen; this only loads and starts. Safe to call again.
 */
export const startAnalytics = analytics.start;
/** The opt-out's steps: capture, the recorder, and whatever was queued. */
export const stopAnalytics = analytics.stop;
/** One event, sent now or once the library has loaded; dropped when off. */
export const captureAnalyticsEvent = analytics.capture;
/** Teardown for whoever called startAnalytics. */
export const disposeAnalytics = analytics.dispose;
