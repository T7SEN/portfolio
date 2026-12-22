"use client";

import { usePathname } from "next/navigation";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
} from "react";

import { calmStore } from "@/lib/calm-store";
import { CARRY_FADE_MS, carryStore, isLiveCarry } from "@/lib/carry";
import { isFieldRoute as isOnFieldRoute } from "@/lib/field-routes";
import { storyBridge } from "@/lib/story-bridge";
import { tierStore } from "@/lib/tier-store";

import { createEngineSession, type EngineSession } from "./engine-session";
import { startPointerInput } from "./pointer-input";
import { TierSky } from "./tier-sky";
import { TierStill } from "./tier-still";

// The wrapper's own opacity, faded by the Web Animations API so the fade
// owns no class or inline style, and stops at once when cancelled. Where
// the API is missing the wrapper shows and hides as before P6.5.
function fadeWrapper(
  wrapper: HTMLElement,
  to: 0 | 1,
  from: number = 1 - to,
): Animation | null {
  if (typeof wrapper.animate !== "function") return null;
  return wrapper.animate([{ opacity: from }, { opacity: to }], {
    duration: CARRY_FADE_MS,
    fill: to === 0 ? "forwards" : "none",
  });
}

/**
 * The field's place behind the page. The root layout renders it once, so the
 * engine's host element and its canvas survive every route change
 * (REQ-ENG-01). It starts transparent and fades in when the engine reports
 * ready (REQ-PERF-07). From P6.5 the field carries a move away from home
 * (REQ-MOT-02, REQ-MOT-03, lib/carry.ts): the wrapper stays shown on the
 * new page while the field scatters or re-forms, or while tier 3's still or
 * the calm field fades out, then hides as before, and the engine pauses by
 * itself.
 */
export function EngineHost() {
  const pathname = usePathname();
  // Every other route hides the wrapper (field-routes.ts, REQ-CNT-02), but
  // for the length of a carry.
  const isFieldRoute = isOnFieldRoute(pathname);
  const { tier } = useSyncExternalStore(
    tierStore.subscribe,
    tierStore.getSnapshot,
    tierStore.getServerSnapshot,
  );
  const { calm } = useSyncExternalStore(
    calmStore.subscribe,
    calmStore.getSnapshot,
    calmStore.getServerSnapshot,
  );
  const carry = useSyncExternalStore(
    carryStore.subscribe,
    carryStore.getSnapshot,
    carryStore.getServerSnapshot,
  );
  const held = isFieldRoute ? null : carry.hold;
  const wrapperRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const sessionRef = useRef<EngineSession | null>(null);
  const pathRef = useRef(pathname);
  const fadeInRef = useRef<Animation | null>(null);
  // How far a fade out had got when a move ended it.
  const fadedToRef = useRef(0);
  // A still field has nothing to stir, and calm sends no active pointer.
  const canStir = isFieldRoute && !calm && tier !== 3;

  useEffect(() => {
    const wrapper = wrapperRef.current;
    const host = hostRef.current;
    if (wrapper === null || host === null) return;

    const session = createEngineSession(wrapper, host);
    sessionRef.current = session;

    return () => {
      sessionRef.current = null;
      carryStore.reset();
      fadeInRef.current?.cancel();
      void session.dispose();
    };
  }, []);

  useEffect(() => {
    if (!isFieldRoute) return;
    return sessionRef.current?.request();
  }, [isFieldRoute]);

  // Every move between routes, before the browser paints: leaving home
  // starts a carry or a fade, coming home sends the gather after one. The
  // wrapper is shown again faded in, so the canvas's last frame from before
  // it hid never shows on its own. One still on the screen is not hidden
  // first: a live carry goes on into its gather, and a still half faded out
  // comes back from there.
  useLayoutEffect(() => {
    const previous = pathRef.current;
    pathRef.current = pathname;
    if (previous === pathname) return;
    const { hold } = carryStore.getSnapshot();
    carryStore.move(previous, pathname);
    const wrapper = wrapperRef.current;
    if (
      wrapper !== null &&
      isOnFieldRoute(pathname) &&
      !isOnFieldRoute(previous) &&
      !isLiveCarry(hold) &&
      wrapper.dataset.ready === "true"
    ) {
      const from = hold === "fade" ? fadedToRef.current : 0;
      fadeInRef.current?.cancel();
      fadeInRef.current = fadeWrapper(wrapper, 1, from);
    }
  }, [pathname]);

  // Tier 3's still, or the calm field, fades out on the new page; the hold
  // ends with the wrapper hidden, and the fade is dropped then, so the
  // wrapper is whole again the next time it shows.
  useLayoutEffect(() => {
    const wrapper = wrapperRef.current;
    if (wrapper === null || held !== "fade") return;
    const fade = fadeWrapper(wrapper, 0);
    return () => {
      // This runs before the effect above on the way home.
      fadedToRef.current = Number(getComputedStyle(wrapper).opacity) || 0;
      fade?.cancel();
    };
  }, [held, carry.id]);

  // The cursor or a finger stirs the field anywhere in the window
  // (REQ-SCR-06). Leaving the route, turning calm on or unmounting removes
  // every listener.
  useEffect(() => {
    const wrapper = wrapperRef.current;
    if (!canStir || wrapper === null) return;
    return startPointerInput({
      send: storyBridge.setPointer,
      area: () => wrapper.getBoundingClientRect(),
    });
  }, [canStir]);

  return (
    <div
      ref={wrapperRef}
      data-testid="engine-field"
      data-carry={held ?? undefined}
      aria-hidden="true"
      hidden={!isFieldRoute && held === null}
      className="group/field pointer-events-none fixed inset-0 -z-10 opacity-0 transition-opacity duration-700 ease-out [--field-veil:0.7] data-[ready=true]:opacity-100 data-[tier=3]:[--field-veil:0.75]"
    >
      {/* The engine owns this element and the canvas inside it. React never
          renders children here. */}
      <div ref={hostRef} data-part="host" className="absolute inset-0" />
      {/* Tier 3's picture stays in the wrapper on every route once chosen,
          so coming home fades it in with the wrapper, already loaded. */}
      {tier === 3 ? (
        <>
          <TierStill />
          {/* The contact chapter's sky over the picture (D-146). */}
          <TierSky />
        </>
      ) : null}
      {/* Dims the field so the text over it keeps 4.5 to 1 against the
          brightest pixel behind it. The strength is --field-veil on the
          wrapper, set from the headed contrast measurement: 0.7, and 0.75
          over tier 3's still, where a full glow dot of the halftone's
          sprinkle behind the hero's muted text read 4.49 to 1 at 0.7. */}
      <div
        data-part="veil"
        className="absolute inset-0 bg-void opacity-(--field-veil) transition-opacity duration-700 ease-out motion-reduce:transition-none"
      />
    </div>
  );
}
