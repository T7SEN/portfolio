import { calmStore, type CalmStore } from "@/lib/calm-store";
import { overlayStore, type OverlayStore } from "@/lib/overlay-store";

/** Carries the page to a part of it: the live Lenis's own glide. */
export type SectionGlide = (target: HTMLElement) => void;

/**
 * Sent on the window as a glide to a part of the page starts (not a jump),
 * so the making-of's slide lets it pass through instead of settling it on a
 * card when its scroll stalls (pass-viewer.tsx, D-180).
 */
export const SECTION_GLIDE_EVENT = "section-glide";

export type SectionScroller = {
  /**
   * Scrolls the page to the element with this id ("work" or "#work"), the
   * way a wheel glide would: through Lenis while it lives, otherwise the
   * browser's own smooth scroll, and a jump under calm or reduced motion
   * (REQ-A11Y-03, REQ-A11Y-04). While the menu or the palette is open it
   * waits for it to close. False when no such element is on this page, so
   * the caller can go to the page that has it.
   */
  scrollToSection(id: string): boolean;
  /**
   * The smooth scroll hands over its Lenis's glide while Lenis lives.
   * Returns the release, which leaves a newer glide alone.
   */
  setGlide(glide: SectionGlide): () => void;
};

export type SectionScrollerOptions = {
  doc?: () => Document | undefined;
  overlay?: Pick<OverlayStore, "getSnapshot" | "subscribe">;
  calm?: Pick<CalmStore, "getSnapshot" | "subscribe">;
};

/**
 * How often a browser glide is aimed again after something other than the
 * visitor stopped it short, and how far from its place still counts as
 * landed, in CSS px.
 */
export const GLIDE_RETRIES = 3;
export const GLIDE_LANDED_PX = 4;

/**
 * The watch also looks every GLIDE_CHECK_MS for a page that has stopped
 * short: a glide cut before it moved fires no scrollend. Two looks in a row
 * at the same place count as stopped. It ends after GLIDE_WATCH_MS.
 */
export const GLIDE_CHECK_MS = 250;
export const GLIDE_WATCH_MS = 6_000;

// The visitor's own moves: any of them ends the watch, so a glide is never
// aimed again over a scroll the visitor made.
const VISITOR_INPUTS = ["wheel", "touchstart", "pointerdown", "keydown"];

export function createSectionScroller({
  doc = () => (typeof document === "undefined" ? undefined : document),
  overlay = overlayStore,
  calm = calmStore,
}: SectionScrollerOptions = {}): SectionScroller {
  let glide: SectionGlide | null = null;
  // Each call takes a new number; a scroll still waiting for an overlay to
  // close gives way to a later call.
  let latest = 0;
  let stopWaiting: (() => void) | null = null;
  let stopWatching: (() => void) | null = null;

  // Where block "start" puts the target's top: its own scroll margin and
  // the page's scroll padding.
  function restingTop(page: Document, target: HTMLElement): number {
    const view = page.defaultView;
    if (view === null) return 0;
    const margin = parseFloat(view.getComputedStyle(target).scrollMarginTop);
    const padding = parseFloat(
      view.getComputedStyle(page.documentElement).scrollPaddingTop,
    );
    return (
      (Number.isFinite(margin) ? margin : 0) +
      (Number.isFinite(padding) ? padding : 0)
    );
  }

  // The browser's smooth scroll ends where any other scroll write cuts it,
  // such as the scroll story's first measurement as it starts, which puts
  // the page back where it stood (ScrollTrigger.refresh). Without this a
  // skip link pressed in that moment leaves the page near the top. A glide
  // that ends short of its target is aimed again, up to GLIDE_RETRIES times,
  // until the visitor moves, a newer call comes, the page can go no further
  // or GLIDE_WATCH_MS pass. Its end is heard at scrollend, and also seen by
  // looking every GLIDE_CHECK_MS, since a glide cut before it moved fires no
  // scrollend, and a browser without scrollend has only the looks (D-197).
  function watchGlide(page: Document, name: string, ticket: number) {
    stopWatching?.();
    const view = page.defaultView;
    if (view === null) return;
    let left = GLIDE_RETRIES;
    let lastY = view.scrollY;
    let stillLooks = 0;
    let looks = 0;
    const hasScrollEnd = "onscrollend" in view;

    const stop = () => {
      for (const type of VISITOR_INPUTS) {
        view.removeEventListener(type, stop, true);
      }
      if (hasScrollEnd) view.removeEventListener("scrollend", check);
      view.clearInterval(timer);
      if (stopWatching === stop) stopWatching = null;
    };

    const check = () => {
      const target = page.getElementById(name);
      if (ticket !== latest || target === null) return stop();
      const off = target.getBoundingClientRect().top - restingTop(page, target);
      const root = page.scrollingElement ?? page.documentElement;
      const atEnd =
        off > 0 && view.scrollY + view.innerHeight >= root.scrollHeight - 1;
      if (Math.abs(off) <= GLIDE_LANDED_PX || atEnd || left <= 0) {
        return stop();
      }
      left -= 1;
      stillLooks = 0;
      run(page, name, ticket, true);
    };

    const timer = view.setInterval(() => {
      looks += 1;
      if (looks * GLIDE_CHECK_MS >= GLIDE_WATCH_MS) return stop();
      const y = view.scrollY;
      stillLooks = y === lastY ? stillLooks + 1 : 0;
      lastY = y;
      if (stillLooks >= 2) check();
    }, GLIDE_CHECK_MS);

    for (const type of VISITOR_INPUTS) {
      view.addEventListener(type, stop, { capture: true, passive: true });
    }
    if (hasScrollEnd) view.addEventListener("scrollend", check);
    stopWatching = stop;
  }

  function isCalm(): boolean {
    // The calm store refreshes the OS setting for its first subscriber, so
    // code outside React subscribes before it reads (calm-store.ts).
    const unsubscribe = calm.subscribe(() => undefined);
    const { calm: on } = calm.getSnapshot();
    unsubscribe();
    return on;
  }

  function run(page: Document, id: string, ticket: number, again = false) {
    if (ticket !== latest) return;
    const target = page.getElementById(id);
    if (target === null) return;
    const view = page.defaultView;
    if (glide !== null) {
      // Lenis keeps its own target through a refresh; no watch needed.
      if (!again) stopWatching?.();
      view?.dispatchEvent(new Event(SECTION_GLIDE_EVENT));
      glide(target);
      return;
    }
    const calm = isCalm();
    if (!calm) view?.dispatchEvent(new Event(SECTION_GLIDE_EVENT));
    target.scrollIntoView({
      block: "start",
      behavior: calm ? "instant" : "smooth",
    });
    if (!again) {
      if (calm) stopWatching?.();
      else watchGlide(page, id, ticket);
    }
  }

  return {
    scrollToSection(id) {
      const page = doc();
      const name = id.startsWith("#") ? id.slice(1) : id;
      if (page === undefined || name === "") return false;
      if (page.getElementById(name) === null) return false;

      latest += 1;
      const ticket = latest;
      stopWaiting?.();
      stopWaiting = null;
      if (overlay.getSnapshot() === null) {
        run(page, name, ticket);
        return true;
      }

      // Lenis holds still while an overlay is open and starts again when it
      // closes; the scroll runs after every listener of that close.
      const unsubscribe = overlay.subscribe(() => {
        if (overlay.getSnapshot() !== null) return;
        unsubscribe();
        stopWaiting = null;
        queueMicrotask(() => run(page, name, ticket));
      });
      stopWaiting = unsubscribe;
      return true;
    },

    setGlide(next) {
      glide = next;
      return () => {
        if (glide === next) glide = null;
      };
    },
  };
}

const scroller = createSectionScroller();

/**
 * Scrolls the page to one of its parts by id: the glide the palette, the skip
 * links and the rail's names all go through, on every page. False when the part
 * is not on this page. See SectionScroller.
 */
export function scrollToSection(id: string): boolean {
  return scroller.scrollToSection(id);
}

/** The smooth scroll's own seat for its Lenis glide (smooth-scroll.tsx). */
export const sectionGlides: Pick<SectionScroller, "setGlide"> = {
  setGlide: (glide) => scroller.setGlide(glide),
};
