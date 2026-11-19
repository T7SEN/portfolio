import type { Tier, TierReason } from "@/engine/types";
import { tierStore, type TierStore } from "@/lib/tier-store";

import { currentBrowserFamily, type BrowserFamily } from "./browser-family";
import {
  captureAnalyticsEvent,
  type AnalyticsProperties,
} from "./load-analytics";

// REQ-ENG-10: which tier each visit ends on and why, so a renderer that
// fails in the field is seen. The reason says how the tier was reached, so
// one event covers the probe's result and every fallback; a second marks
// the reasons that are a renderer failing.

export const TIER_CHOSEN_EVENT = "engine_tier_chosen";
export const RENDERER_FAILED_EVENT = "engine_renderer_failed";

/**
 * Everything an engine event says, and nothing else: no adapter, no GPU
 * string, no frame rate, nothing about the visitor.
 */
export type EngineEventProperties = {
  tier: Tier;
  reason: TierReason;
  browser: BrowserFamily;
};

// Every reason is sorted here, so a new one fails to compile until someone
// decides whether it is a failure. True: a renderer could not start, or
// lost its device. A slow or failed probe is a measurement, not a failure.
const IS_RENDERER_FAILURE: Record<TierReason, boolean> = {
  forced: false,
  "save-data": false,
  phone: false,
  "no-webgpu": false,
  "no-adapter": false,
  "fallback-adapter": false,
  "adapter-limits": false,
  "probe-pass": false,
  "probe-slow": false,
  "probe-failed": false,
  "webgpu-init-fallback": true,
  "no-backend": true,
  "device-lost": true,
};

export type EngineEventOptions = {
  capture?: (event: string, properties: AnalyticsProperties) => void;
  browser?: () => BrowserFamily;
};

/**
 * Sends one engine event with its three properties. The analytics module
 * drops it while analytics are off, and drops what waits for the library
 * when the visitor opts out.
 */
export function captureEngineEvent(
  event: typeof TIER_CHOSEN_EVENT | typeof RENDERER_FAILED_EVENT,
  { tier, reason }: { tier: Tier; reason: TierReason },
  {
    capture = captureAnalyticsEvent,
    browser = currentBrowserFamily,
  }: EngineEventOptions = {},
) {
  try {
    const properties: EngineEventProperties = {
      tier,
      reason,
      browser: browser(),
    };
    capture(event, properties);
  } catch {
    // Analytics never break the page (REQ-PRIV-04).
  }
}

export type EngineEvents = {
  /** Follows the tier store; returns the teardown. */
  start(): () => void;
};

export function createEngineEvents({
  store = tierStore,
  ...options
}: EngineEventOptions & { store?: TierStore } = {}): EngineEvents {
  // Each tier and reason once a page load, however often the store wakes
  // its listeners and however often start runs.
  const sent = new Set<string>();

  function read() {
    const { tier, reason } = store.getSnapshot();
    if (tier === null || reason === null) return;
    const key = `${tier}:${reason}`;
    if (sent.has(key)) return;
    sent.add(key);
    captureEngineEvent(TIER_CHOSEN_EVENT, { tier, reason }, options);
    if (IS_RENDERER_FAILURE[reason]) {
      captureEngineEvent(RENDERER_FAILED_EVENT, { tier, reason }, options);
    }
  }

  return {
    start() {
      const unsubscribe = store.subscribe(read);
      // The engine may have chosen before anyone listened here.
      read();
      return unsubscribe;
    },
  };
}

const engineEvents = createEngineEvents();

/**
 * Starts sending engine events from the tier store. Returns its teardown.
 * Safe before analytics have loaded: events wait for the library, and are
 * dropped if the visitor opts out first.
 */
export const startEngineEvents = engineEvents.start;
