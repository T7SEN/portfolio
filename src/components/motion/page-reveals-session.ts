import {
  REVEAL_START,
  TITLE_FADE,
  TITLE_REVEAL,
} from "@/components/story/motion-timing";
import { calmStore, type CalmStore } from "@/lib/calm-store";
import type { Motion } from "@/lib/load-motion";

import { REVEAL_BLOCK, REVEAL_WAITING, REVEALS_MODE } from "./reveal-marks";

// A block rises this far as it fades in, with the titles' weighted ease out
// (REQ-MOT-05, REQ-SCR-05).
export const BLOCK_RISE = { y: 18, duration: 0.8, ease: "power3.out" } as const;

// Titles and blocks that come into view on the same frame follow one another
// by this much, so a row of cards reads in order. From the sixth on, the rest
// start together, so a long run never trails off the screen.
export const FOLLOW_S = 0.08;
const MAX_FOLLOW = 5;

/** The parts of GSAP the reveals use. */
export type RevealMotion = {
  gsap: Pick<Motion["gsap"], "context" | "fromTo">;
  ScrollTrigger: Pick<Motion["ScrollTrigger"], "create" | "refresh">;
  SplitText: Pick<Motion["SplitText"], "create">;
};

/** Where an element sits now: its top against the screen, and whether it is drawn. */
export type Place = { top: number; isShown: boolean };

export type RevealOptions = {
  /** The page's main element: every title and block sits inside it. */
  root: HTMLElement;
  calm?: Pick<CalmStore, "getSnapshot" | "subscribe">;
  view?: Pick<Window, "innerHeight">;
  fonts?: Pick<FontFaceSet, "ready"> | null;
  place?: (element: HTMLElement) => Place;
};

type RevealKind = "title" | "block";
type RevealItem = { element: HTMLElement; kind: RevealKind };

type Tween = ReturnType<RevealMotion["gsap"]["fromTo"]>;
type Trigger = ReturnType<RevealMotion["ScrollTrigger"]["create"]>;
type Split = ReturnType<RevealMotion["SplitText"]["create"]>;
type Context = ReturnType<RevealMotion["gsap"]["context"]>;

// A visually hidden heading (1 px) is for screen readers, and a block hidden
// at this width has no box: neither has anything to reveal.
function placeOf(element: HTMLElement): Place {
  const box = element.getBoundingClientRect();
  return { top: box.top, isShown: box.width > 1 && box.height > 1 };
}

function inDocumentOrder(a: RevealItem, b: RevealItem): number {
  return a.element.compareDocumentPosition(b.element) &
    Node.DOCUMENT_POSITION_FOLLOWING
    ? -1
    : 1;
}

/**
 * What the reveals act on, in page order: each block marked data-reveal
 * (the outermost, when one sits inside another), and each part title, an h2
 * outside every block, since a block takes its title with it. A title that
 * holds more than words rises whole, as a block does.
 */
export function readRevealItems(
  root: HTMLElement,
  place: (element: HTMLElement) => Place = placeOf,
): RevealItem[] {
  const selector = `[${REVEAL_BLOCK}]`;
  const blocks = [...root.querySelectorAll<HTMLElement>(selector)].filter(
    (block) => block.parentElement?.closest(selector) == null,
  );
  const titles = [...root.querySelectorAll<HTMLElement>("h2")].filter(
    (title) => title.closest(selector) === null,
  );
  return [
    ...titles.map((element): RevealItem => ({
      element,
      kind: element.children.length === 0 ? "title" : "block",
    })),
    ...blocks.map((element): RevealItem => ({ element, kind: "block" })),
  ]
    .filter(({ element }) => place(element).isShown)
    .sort(inDocumentOrder);
}

// gsap.context does not restore the page's current context when its
// function throws (gsap-core.js 3.15.1, Context.add), so every animation made
// later anywhere on the page would land in the failed one. The function
// given to it therefore never throws: the error is kept and thrown again once
// the context has returned.
function contained(run: () => void) {
  const state: { failure?: { error: unknown } } = {};
  const body = () => {
    try {
      run();
    } catch (error) {
      state.failure = { error };
    }
  };
  const rethrow = () => {
    if (state.failure) throw state.failure.error;
  };
  return { body, rethrow };
}

/**
 * Starts the reveals on a page other than the home page and returns their
 * teardown (REQ-MOT-05).
 *
 * Below the first screen, each part title rises word by word and each block
 * marked data-reveal rises 18 px and fades in, once, when its top is 15%
 * inside the screen, as the home story's titles do. Whatever is in view or
 * above it when they start stays as it is (REQ-PERF-01), and the hidden
 * states are set only here, so with scripts off every word shows
 * (REQ-CNT-01). In calm mode and under reduced motion every reveal is a
 * fade of 0.3 s, and a switch while some wait rebuilds those (REQ-A11Y-03,
 * REQ-A11Y-04). Focus that lands inside a waiting block reveals it at once,
 * so a focused control is never hidden (WCAG 2.4.7).
 *
 * The teardown reverts every tween and split, kills every trigger and
 * removes every listener (REQ-SCR-04). If setting up fails part way, the
 * same teardown runs before the error is passed on, so nothing stays hidden.
 */
export function startReveals(
  motion: RevealMotion,
  options: RevealOptions,
): () => void {
  const { gsap, ScrollTrigger, SplitText } = motion;
  const {
    root,
    calm = calmStore,
    view = window,
    fonts = "fonts" in document ? document.fonts : null,
    place = placeOf,
  } = options;
  const items = readRevealItems(root, place);

  // Revealed, or in view or above it when the reveals were built.
  const settled = new Set<HTMLElement>();
  const waiting = new Map<
    HTMLElement,
    { tween: Tween; trigger: Trigger | null }
  >();
  const splits: Split[] = [];
  let context: Context | null = null;
  let isCalm = false;
  let isStopped = false;
  let unsubscribeCalm: (() => void) | null = null;
  let resizeObserver: ResizeObserver | null = null;
  let resizeFrame = 0;
  let lastHeights = "";
  let follow = 0;
  let followFrame = 0;

  // Both start hidden at once (lazy: false), not on GSAP's next tick, so a
  // reveal set up while calm changes can never miss its start. A block
  // gives its inline transform and opacity back once it has risen, so
  // nothing it leaves behind fights a hover lift or a sticky place.
  function hide({ element, kind }: RevealItem): Tween {
    if (isCalm) {
      return gsap.fromTo(
        element,
        { opacity: 0 },
        {
          opacity: 1,
          ...TITLE_FADE,
          paused: true,
          lazy: false,
          clearProps: "opacity",
        },
      );
    }
    if (kind === "title") {
      const split = SplitText.create(element, {
        type: "words",
        mask: "words",
      });
      splits.push(split);
      return gsap.fromTo(
        split.words,
        { yPercent: 100, opacity: 0 },
        { yPercent: 0, opacity: 1, ...TITLE_REVEAL, paused: true, lazy: false },
      );
    }
    return gsap.fromTo(
      element,
      { y: BLOCK_RISE.y, opacity: 0 },
      {
        y: 0,
        opacity: 1,
        duration: BLOCK_RISE.duration,
        ease: BLOCK_RISE.ease,
        paused: true,
        lazy: false,
        clearProps: "transform,opacity",
      },
    );
  }

  function nextFollow(): number {
    if (followFrame === 0) {
      followFrame = requestAnimationFrame(() => {
        followFrame = 0;
        follow = 0;
      });
    }
    const delay = Math.min(follow, MAX_FOLLOW) * FOLLOW_S;
    follow += 1;
    return delay;
  }

  function reveal(element: HTMLElement, isFocus = false) {
    const entry = waiting.get(element);
    if (entry === undefined || isStopped) return;
    waiting.delete(element);
    settled.add(element);
    element.removeAttribute(REVEAL_WAITING);
    // A trigger that fires kills itself (once); focus gets there first.
    if (isFocus) entry.trigger?.kill();
    entry.tween.delay(isCalm || isFocus ? 0 : nextFollow()).restart(true);
  }

  function clearReveals() {
    context?.revert();
    context = null;
    for (const [element, { trigger }] of waiting) {
      trigger?.kill();
      element.removeAttribute(REVEAL_WAITING);
    }
    waiting.clear();
    for (const split of splits.splice(0)) split.revert();
  }

  // Run again when calm changes, for what still waits. Reverting first shows
  // everything whole, so a switch never leaves anything hidden.
  function buildReveals() {
    clearReveals();
    root.setAttribute(REVEALS_MODE, isCalm ? "fade" : "rise");
    const pending = items.filter((item) => {
      if (settled.has(item.element)) return false;
      const { top, isShown } = place(item.element);
      if (!isShown) return false;
      if (top < view.innerHeight) {
        settled.add(item.element);
        return false;
      }
      return true;
    });
    if (pending.length === 0) return;

    const reveals = contained(() => {
      for (const item of pending) {
        const { element } = item;
        const entry: { tween: Tween; trigger: Trigger | null } = {
          tween: hide(item),
          trigger: null,
        };
        waiting.set(element, entry);
        element.setAttribute(REVEAL_WAITING, "");
        entry.trigger = ScrollTrigger.create({
          trigger: element,
          start: REVEAL_START,
          once: true,
          onEnter: () => reveal(element),
        });
      }
    });
    context = gsap.context(reveals.body, root);
    reveals.rethrow();
  }

  function onFocus(event: FocusEvent) {
    const { target } = event;
    if (!(target instanceof Node)) return;
    for (const element of [...waiting.keys()]) {
      if (element.contains(target)) reveal(element, true);
    }
  }

  // Late images and fonts, the contact form's sent state and the footer's
  // Sound panel change the page's height without a resize, which moves every
  // trigger. So main and the body are watched, and the triggers measured
  // again, once a frame at most.
  function watchHeight() {
    if (typeof ResizeObserver === "undefined") return;
    const body = root.ownerDocument.body;
    const heights = () =>
      `${root.getBoundingClientRect().height} ${body.getBoundingClientRect().height}`;
    resizeObserver = new ResizeObserver(() => {
      const now = heights();
      if (now === lastHeights || resizeFrame !== 0) return;
      lastHeights = now;
      resizeFrame = requestAnimationFrame(() => {
        resizeFrame = 0;
        if (!isStopped) ScrollTrigger.refresh();
      });
    });
    lastHeights = heights();
    resizeObserver.observe(root);
    resizeObserver.observe(body);
  }

  function stop() {
    if (isStopped) return;
    isStopped = true;
    unsubscribeCalm?.();
    unsubscribeCalm = null;
    resizeObserver?.disconnect();
    resizeObserver = null;
    if (resizeFrame !== 0) cancelAnimationFrame(resizeFrame);
    resizeFrame = 0;
    if (followFrame !== 0) cancelAnimationFrame(followFrame);
    followFrame = 0;
    root.removeEventListener("focusin", onFocus);
    clearReveals();
    root.removeAttribute(REVEALS_MODE);
  }

  try {
    // Subscribing first: the store reads the system setting again when its
    // first listener arrives.
    unsubscribeCalm = calm.subscribe(() => {
      const next = calm.getSnapshot().calm;
      if (isStopped || next === isCalm) return;
      isCalm = next;
      try {
        buildReveals();
      } catch {
        // What still waits stays whole and visible, with no reveal.
        clearReveals();
      }
    });
    isCalm = calm.getSnapshot().calm;
    buildReveals();
    root.addEventListener("focusin", onFocus);
    watchHeight();
  } catch (error) {
    stop();
    throw error;
  }

  // Late fonts change line heights, and with them every position.
  void fonts?.ready.then(() => {
    if (!isStopped) ScrollTrigger.refresh();
  });

  return stop;
}
