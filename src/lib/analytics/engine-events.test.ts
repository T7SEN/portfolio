import { describe, expect, it, vi } from "vitest";

import type { TierReason } from "@/engine/types";
import { createTierStore } from "@/lib/tier-store";

import type { ConsentSnapshot, ConsentStore } from "./consent-store";
import {
  RENDERER_FAILED_EVENT,
  TIER_CHOSEN_EVENT,
  captureEngineEvent,
  createEngineEvents,
} from "./engine-events";
import { createAnalytics, type PosthogLike } from "./load-analytics";

const ALL_REASONS: TierReason[] = [
  "forced",
  "save-data",
  "phone",
  "no-webgpu",
  "no-adapter",
  "fallback-adapter",
  "adapter-limits",
  "probe-pass",
  "probe-slow",
  "probe-failed",
  "webgpu-init-fallback",
  "no-backend",
  "device-lost",
];
const FAILURES: TierReason[] = [
  "webgpu-init-fallback",
  "no-backend",
  "device-lost",
];

function setup() {
  const store = createTierStore();
  const capture = vi.fn();
  const events = createEngineEvents({
    store,
    capture,
    browser: () => "chromium",
  });
  return { store, capture, events };
}

function consentOf(initial: "on" | "off") {
  let snapshot: ConsentSnapshot = {
    analytics: initial,
    reason: initial === "on" ? null : "chosen",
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
      return () => void listeners.delete(listener);
    },
    optOut: () => set({ analytics: "off", reason: "chosen", cardSeen: true }),
    optIn: () => set({ analytics: "on", reason: null, cardSeen: true }),
    dismissCard: () => undefined,
  };
  return store;
}

function library() {
  return {
    init: vi.fn(),
    capture: vi.fn(),
    opt_out_capturing: vi.fn(),
    opt_in_capturing: vi.fn(),
    has_opted_out_capturing: vi.fn(() => false),
    stopSessionRecording: vi.fn(),
    startSessionRecording: vi.fn(),
  } satisfies PosthogLike;
}

describe("engine events", () => {
  it("REQ-ENG-10 an engine event carries only tier, reason and browser family", () => {
    const { store, capture, events } = setup();
    events.start();

    store.apply({ type: "tierChosen", tier: 1, reason: "probe-pass" });

    expect(capture).toHaveBeenCalledTimes(1);
    expect(capture).toHaveBeenCalledWith(TIER_CHOSEN_EVENT, {
      tier: 1,
      reason: "probe-pass",
      browser: "chromium",
    });
    const [, properties] = capture.mock.calls[0] ?? [];
    expect(Object.keys(properties as object).sort()).toEqual([
      "browser",
      "reason",
      "tier",
    ]);
  });

  it("REQ-ENG-10 captureEngineEvent drops anything else it is handed", () => {
    const capture = vi.fn();
    const snapshot = {
      tier: 2 as const,
      reason: "phone" as const,
      // What a tier snapshot or a careless caller could carry along.
      ready: true,
      particles: 250_000,
      look: "halftone",
      adapter: "ANGLE (NVIDIA GeForce RTX 5090 Direct3D11)",
    };

    captureEngineEvent(TIER_CHOSEN_EVENT, snapshot, {
      capture,
      browser: () => "safari",
    });

    expect(capture).toHaveBeenCalledWith(TIER_CHOSEN_EVENT, {
      tier: 2,
      reason: "phone",
      browser: "safari",
    });
  });

  it("REQ-ENG-10 the browser family comes from the user agent alone, as one of four words", () => {
    const store = createTierStore();
    const capture = vi.fn();
    // The default reader, on the test environment's own navigator.
    createEngineEvents({ store, capture }).start();

    store.apply({ type: "tierChosen", tier: 3, reason: "save-data" });

    const [, properties] = capture.mock.calls[0] ?? [];
    expect(["chromium", "firefox", "safari", "other"]).toContain(
      (properties as { browser: string }).browser,
    );
  });

  it.each(ALL_REASONS)(
    "REQ-ENG-10 the tier chosen is sent with reason %s, and a renderer failure only when it is one",
    (reason) => {
      const { store, capture, events } = setup();
      events.start();

      store.apply({ type: "tierChosen", tier: 2, reason });

      const names = capture.mock.calls.map(([name]) => name as string);
      expect(names).toEqual(
        FAILURES.includes(reason)
          ? [TIER_CHOSEN_EVENT, RENDERER_FAILED_EVENT]
          : [TIER_CHOSEN_EVENT],
      );
      for (const [, properties] of capture.mock.calls) {
        expect(properties).toEqual({ tier: 2, reason, browser: "chromium" });
      }
    },
  );

  it("REQ-ENG-10 the probe result and each fallback reach PostHog as their own tier and reason", () => {
    const { store, capture, events } = setup();
    events.start();

    // A slow probe hands over to WebGL2, which then loses its device.
    store.apply({ type: "tierChosen", tier: 2, reason: "probe-slow" });
    store.apply({ type: "ready", tier: 2, particles: 250_000 });
    store.apply({ type: "tierChosen", tier: 3, reason: "device-lost" });

    expect(capture.mock.calls).toEqual([
      [
        TIER_CHOSEN_EVENT,
        { tier: 2, reason: "probe-slow", browser: "chromium" },
      ],
      [
        TIER_CHOSEN_EVENT,
        { tier: 3, reason: "device-lost", browser: "chromium" },
      ],
      [
        RENDERER_FAILED_EVENT,
        { tier: 3, reason: "device-lost", browser: "chromium" },
      ],
    ]);
  });

  it("REQ-ENG-10 each tier and reason is sent once a page load, however often the store reports", () => {
    const { store, capture, events } = setup();
    events.start();

    store.apply({ type: "tierChosen", tier: 1, reason: "forced" });
    store.apply({ type: "ready", tier: 1, particles: 1_000_000 });
    store.unready();
    store.apply({ type: "tierChosen", tier: 1, reason: "forced" });
    store.apply({ type: "ready", tier: 1, particles: 1_000_000 });
    // A second start, as a remount would make.
    events.start();

    expect(capture).toHaveBeenCalledTimes(1);

    store.apply({ type: "tierChosen", tier: 2, reason: "forced" });
    expect(capture).toHaveBeenCalledTimes(2);
  });

  it("REQ-ENG-10 a tier chosen before anyone listened is sent at the start", () => {
    const { store, capture, events } = setup();
    store.apply({ type: "tierChosen", tier: 3, reason: "no-backend" });

    events.start();

    expect(capture.mock.calls.map(([name]) => name as string)).toEqual([
      TIER_CHOSEN_EVENT,
      RENDERER_FAILED_EVENT,
    ]);
  });

  it("REQ-ENG-10 nothing is sent before a tier is chosen or after the store is reset", () => {
    const { store, capture, events } = setup();
    events.start();
    expect(capture).not.toHaveBeenCalled();

    store.apply({ type: "frameRate", fps: 60 });
    store.apply({ type: "rendererStarted", backend: "webgpu" });
    expect(capture).not.toHaveBeenCalled();

    store.apply({ type: "tierChosen", tier: 1, reason: "probe-pass" });
    expect(capture).toHaveBeenCalledTimes(1);
    store.reset();
    expect(store.getSnapshot().tier).toBeNull();
    expect(capture).toHaveBeenCalledTimes(1);
  });

  it("REQ-ENG-10 the teardown stops the events", () => {
    const { store, capture, events } = setup();
    const stop = events.start();

    stop();
    store.apply({ type: "tierChosen", tier: 1, reason: "probe-pass" });

    expect(capture).not.toHaveBeenCalled();
  });

  it("REQ-PRIV-04 a capture that throws never reaches the engine's listeners", () => {
    const store = createTierStore();
    const events = createEngineEvents({
      store,
      capture: () => {
        throw new Error("blocked");
      },
      browser: () => "other",
    });
    events.start();

    expect(() =>
      store.apply({ type: "tierChosen", tier: 3, reason: "no-backend" }),
    ).not.toThrow();
  });

  describe("with the analytics module", () => {
    it("REQ-ENG-10 nothing is sent while analytics are off", async () => {
      const posthog = library();
      const analytics = createAnalytics({
        consent: consentOf("off"),
        env: () => ({
          key: "placeholder-key",
          host: "https://eu.i.posthog.com",
        }),
        loadPosthog: async () => posthog,
      });
      const store = createTierStore();
      createEngineEvents({ store, capture: analytics.capture }).start();

      store.apply({ type: "tierChosen", tier: 3, reason: "no-backend" });
      await analytics.start();

      expect(posthog.capture).not.toHaveBeenCalled();
      expect(posthog.init).not.toHaveBeenCalled();
    });

    it("REQ-ENG-10 an event queued before the client exists is not sent after an opt-out", async () => {
      const posthog = library();
      const consent = consentOf("on");
      const analytics = createAnalytics({
        consent,
        env: () => ({
          key: "placeholder-key",
          host: "https://eu.i.posthog.com",
        }),
        loadPosthog: async () => posthog,
      });
      const store = createTierStore();
      createEngineEvents({ store, capture: analytics.capture }).start();
      // The engine reports before the library has loaded.
      store.apply({ type: "tierChosen", tier: 3, reason: "no-backend" });

      consent.optOut();
      consent.optIn();
      await analytics.start();
      store.apply({ type: "ready", tier: 3, particles: 0 });

      expect(posthog.capture).not.toHaveBeenCalled();
    });

    it("REQ-ENG-10 an event queued before the client exists is sent once it does, when analytics stay on", async () => {
      const posthog = library();
      const analytics = createAnalytics({
        consent: consentOf("on"),
        env: () => ({
          key: "placeholder-key",
          host: "https://eu.i.posthog.com",
        }),
        loadPosthog: async () => posthog,
      });
      const store = createTierStore();
      createEngineEvents({
        store,
        capture: analytics.capture,
        browser: () => "firefox",
      }).start();
      store.apply({ type: "tierChosen", tier: 2, reason: "no-webgpu" });
      expect(posthog.capture).not.toHaveBeenCalled();

      await analytics.start();

      expect(posthog.capture.mock.calls).toEqual([
        [
          TIER_CHOSEN_EVENT,
          { tier: 2, reason: "no-webgpu", browser: "firefox" },
        ],
      ]);
    });
  });
});
