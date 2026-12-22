"use client";

import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useSyncExternalStore } from "react";

import { tierStore } from "@/lib/tier-store";

import { loadMeasure, watchReform } from "./carry-reform";

/**
 * Renders nothing. On a study page opened from home on a live tier, it
 * holds the page's title and picture hidden, measures them for the field's
 * re-form and fades them in as the particles land (REQ-MOT-02,
 * carry-reform.ts). Before the browser paints, so the real title never
 * shows ahead of the field. Every other route does nothing; a route change
 * ends it.
 */
export function CarryIsland() {
  const pathname = usePathname();
  const { tier, ready } = useSyncExternalStore(
    tierStore.subscribe,
    tierStore.getSnapshot,
    tierStore.getServerSnapshot,
  );
  const isLive = ready && (tier === 1 || tier === 2);

  // Only a live field re-forms, so the measure's code loads once one has
  // drawn, after first content, ready before a study is opened.
  useEffect(() => {
    if (isLive) void loadMeasure().catch(() => undefined);
  }, [isLive]);

  useLayoutEffect(() => watchReform(pathname), [pathname]);
  return null;
}
