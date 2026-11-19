"use client";

import { useEffect } from "react";

import { afterFirstContent } from "@/components/engine/after-first-content";
import { whenCoverDown } from "@/components/loader/cover-watch";
import { consentStore } from "@/lib/analytics/consent-store";
import { startEngineEvents } from "@/lib/analytics/engine-events";
import {
  disposeAnalytics,
  startAnalytics,
  stopAnalytics,
} from "@/lib/analytics/load-analytics";

/**
 * Analytics for the whole site (REQ-PRIV-01, REQ-PRIV-02): renders nothing,
 * mounted once in the root layout. The library is asked for only after first
 * content and, where the home page's loader cover is up, only once it has
 * lifted, so it never shares a slow connection with the engine's download
 * [T7SEN, 18 Nov 2026] (D-199); and only while the consent store says
 * analytics are on. An
 * opt-out, from this tab or another, stops everything the moment the store
 * reports it; an opt-in starts it, though never before first content. The
 * engine's events (REQ-ENG-10) are followed from the start: they wait for
 * the library, and are dropped by an opt-out.
 */
export function AnalyticsIsland() {
  useEffect(() => {
    let isLate = false;
    // Listening before the first read, so a choice made in another tab
    // while nobody listened is already in the snapshot.
    let before: "on" | "off" | null = null;
    const stopConsent = consentStore.subscribe(() => {
      const now = consentStore.getSnapshot().analytics;
      if (now === before) return;
      before = now;
      if (now === "off") stopAnalytics();
      else if (isLate) void startAnalytics();
    });
    before = consentStore.getSnapshot().analytics;

    const stopEvents = startEngineEvents();
    let cancelCover: (() => void) | null = null;
    const cancel = afterFirstContent(() => {
      cancelCover = whenCoverDown(() => {
        isLate = true;
        if (consentStore.getSnapshot().analytics === "on") {
          void startAnalytics();
        }
      });
    });

    return () => {
      cancel();
      cancelCover?.();
      stopConsent();
      stopEvents();
      disposeAnalytics();
    };
  }, []);

  return null;
}
