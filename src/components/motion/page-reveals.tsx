"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

import { afterFirstContent } from "@/components/engine/after-first-content";
import { loadMotion } from "@/lib/load-motion";

function logFailure(error: unknown) {
  if (process.env.NODE_ENV !== "production") {
    console.error("reveals: failed to start", error);
  }
}

/** The home page's story reveals its own chapter titles (story-runner.ts). */
export function hasPageReveals(pathname: string): boolean {
  return pathname !== "/";
}

/**
 * The reveals on every page but the home page (REQ-MOT-05). It renders
 * nothing: the page is static HTML, readable before any of this runs
 * (REQ-CNT-01). After first content it loads GSAP, ScrollTrigger and
 * SplitText with its own chunk (REQ-PERF-04), and starts the reveals on the
 * page's main. A route change, or unmounting, cancels a pending load or
 * tears the reveals down, and the new page gets its own (REQ-SCR-04). If
 * they cannot start, the page stays as it is.
 */
export function PageReveals() {
  const pathname = usePathname();

  useEffect(() => {
    if (!hasPageReveals(pathname)) return;
    const root = document.getElementById("main");
    if (root === null) return;

    let isCancelled = false;
    let stop: (() => void) | null = null;
    const cancelWait = afterFirstContent(() => {
      Promise.all([loadMotion(), import("./page-reveals-session")])
        .then(([motion, { startReveals }]) => {
          if (isCancelled) return;
          stop = startReveals(motion, { root });
        })
        .catch(logFailure);
    });

    return () => {
      isCancelled = true;
      cancelWait();
      stop?.();
      stop = null;
    };
  }, [pathname]);

  return null;
}
