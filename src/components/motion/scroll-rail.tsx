"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

import { afterFirstContent } from "@/components/engine/after-first-content";

import {
  NATIVE_SCROLLBAR_ATTRIBUTE,
  RAIL_POINTER_QUERY,
} from "./scroll-rail-marks";
import type { ScrollRail as Rail } from "./scroll-rail-session";

function logFailure(error: unknown) {
  if (process.env.NODE_ENV !== "production") {
    console.error("scroll rail: failed to start", error);
  }
}

/**
 * The site's own scrollbar on a fine pointer (D-228, REQ-MOT-08). It
 * renders nothing: globals.css hides the native bar from the first paint,
 * so nothing shifts, and after first content this loads the rail with its
 * own chunk and starts it. A coarse pointer keeps the platform's own bar,
 * and the rail goes or comes as the pointer changes. If the rail cannot
 * start, the native bar comes back. Each new page is measured again; the
 * rail outlives the move, as the bar does (REQ-SCR-04 on unmount).
 */
export function ScrollRail() {
  const pathname = usePathname();
  const rail = useRef<Rail | null>(null);

  useEffect(() => {
    const fine = window.matchMedia(RAIL_POINTER_QUERY);
    let isCancelled = false;
    let isLoading = false;

    const sync = () => {
      if (!fine.matches) {
        rail.current?.stop();
        rail.current = null;
        return;
      }
      if (rail.current !== null || isLoading) return;
      isLoading = true;
      import("./scroll-rail-session")
        .then(({ startScrollRail }) => {
          isLoading = false;
          if (isCancelled || !fine.matches || rail.current !== null) return;
          rail.current = startScrollRail();
          document.documentElement.removeAttribute(NATIVE_SCROLLBAR_ATTRIBUTE);
        })
        .catch((error: unknown) => {
          isLoading = false;
          document.documentElement.setAttribute(NATIVE_SCROLLBAR_ATTRIBUTE, "");
          logFailure(error);
        });
    };

    const cancelWait = afterFirstContent(() => {
      fine.addEventListener("change", sync);
      sync();
    });

    return () => {
      isCancelled = true;
      cancelWait();
      fine.removeEventListener("change", sync);
      rail.current?.stop();
      rail.current = null;
    };
  }, []);

  // The new page is in place once React commits it.
  useEffect(() => {
    rail.current?.measure();
  }, [pathname]);

  return null;
}
