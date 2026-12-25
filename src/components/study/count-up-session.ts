import { REVEAL_WAITING } from "@/components/motion/reveal-marks";
import { calmStore, type CalmStore } from "@/lib/calm-store";

/** One count, from 0 to the exact value (REQ-MOT-06). */
export const COUNT_MS = 1400;

// A hidden tab draws no frames, so the exact value never waits on one: a
// timer writes it this long after the count should have ended.
const LIMIT_SLACK_MS = 250;

// Some browsers report a box wholly in view as a ratio a hair under 1, so
// the count is asked for from here on.
const WHOLE_RATIO = 0.99;

// The screen and everything above it: further up than any page is long.
const ABOVE_MARGIN = "1000000px 0px 0px 0px";

const GROUPING = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });

/** A whole number as the page writes it: en-GB grouping, "6,713". */
export function formatWhole(value: number): string {
  return GROUPING.format(value);
}

/**
 * The figure elapsedMs into the count: GSAP's power3.out (a quartic ease
 * out), rounded down, so it climbs fast and settles slowly, never passes the
 * value, and shows the exact value only once the count has ended.
 */
export function countAt(value: number, elapsedMs: number): number {
  const progress = Math.min(Math.max(elapsedMs / COUNT_MS, 0), 1);
  if (progress >= 1) return value;
  return Math.floor(value * (1 - (1 - progress) ** 4));
}

type Observer = Pick<IntersectionObserver, "observe" | "disconnect">;
type ObserverFactory = (
  callback: IntersectionObserverCallback,
  init: IntersectionObserverInit,
) => Observer;

export type CountUpOptions = {
  calm?: Pick<CalmStore, "getSnapshot" | "subscribe">;
  view?: Pick<Window, "innerHeight">;
  /** Makes an IntersectionObserver; null where the browser has none. */
  createObserver?: ObserverFactory | null;
  now?: () => number;
  requestFrame?: (run: () => void) => number;
  cancelFrame?: (handle: number) => void;
};

function browserObserver(): ObserverFactory | null {
  if (typeof IntersectionObserver === "undefined") return null;
  return (callback, init) => new IntersectionObserver(callback, init);
}

// Writes into the text node React rendered, so React's own node stays the
// one on the page.
function write(element: HTMLElement, text: string) {
  const node = element.firstChild;
  if (node instanceof Text && element.childNodes.length === 1) {
    if (node.data !== text) node.data = text;
  } else {
    element.textContent = text;
  }
}

// Calls back once the reveal that holds the block hidden has played or been
// undone, whoever removed the mark.
function whenRevealed(block: Element, run: () => void): () => void {
  if (typeof MutationObserver === "undefined") {
    run();
    return () => undefined;
  }
  const observer = new MutationObserver(() => {
    if (block.hasAttribute(REVEAL_WAITING)) return;
    observer.disconnect();
    run();
  });
  observer.observe(block, {
    attributes: true,
    attributeFilter: [REVEAL_WAITING],
  });
  return () => observer.disconnect();
}

/**
 * Counts the digits once from 0 up to the value as the whole number comes on
 * screen, and returns its teardown, which leaves the exact value (REQ-MOT-06).
 *
 * A number in view or above it when this starts, a calm visitor and a browser
 * with no IntersectionObserver keep it as it is. Within a screen below the
 * view, unseen, it waits at 0, so a scroll meets it there; a jump from further
 * down may show the exact figure for a moment before the count begins. It
 * counts once it is wholly on screen and, inside a block a reveal still holds
 * hidden, when that reveal plays, so the two start together. Passing it unseen,
 * by a scroll or by a jump from any distance, leaves it as it is for good. Calm
 * mode turning on writes the exact value at once (REQ-A11Y-03, REQ-A11Y-04).
 */
export function startCountUp(
  digits: HTMLElement,
  value: number,
  options: CountUpOptions = {},
): () => void {
  const {
    calm = calmStore,
    view = window,
    createObserver = browserObserver(),
    now = () => performance.now(),
    requestFrame = (run) => requestAnimationFrame(run),
    cancelFrame = (handle) => cancelAnimationFrame(handle),
  } = options;
  const exact = formatWhole(value);

  if (
    createObserver === null ||
    calm.getSnapshot().calm ||
    digits.getBoundingClientRect().top < view.innerHeight
  ) {
    return () => undefined;
  }

  // waiting: as it is, out of reach. primed: at 0, below the screen.
  // deferred: wholly on screen, its block still hidden by a reveal.
  let state: "waiting" | "primed" | "deferred" | "counting" | "done" =
    "waiting";
  let startedAt = 0;
  let frame = 0;
  let limit: ReturnType<typeof setTimeout> | null = null;
  let stopWatch: (() => void) | null = null;
  let unsubscribeCalm: (() => void) | null = null;
  const observers: Observer[] = [];

  function finish() {
    if (state === "done") return;
    state = "done";
    for (const observer of observers.splice(0)) observer.disconnect();
    stopWatch?.();
    stopWatch = null;
    unsubscribeCalm?.();
    unsubscribeCalm = null;
    if (frame !== 0) cancelFrame(frame);
    frame = 0;
    if (limit !== null) clearTimeout(limit);
    limit = null;
    write(digits, exact);
  }

  function tick() {
    frame = 0;
    const elapsed = now() - startedAt;
    if (elapsed >= COUNT_MS) {
      finish();
      return;
    }
    write(digits, formatWhole(countAt(value, elapsed)));
    frame = requestFrame(tick);
  }

  function count() {
    state = "counting";
    startedAt = now();
    write(digits, formatWhole(0));
    frame = requestFrame(tick);
    limit = setTimeout(finish, COUNT_MS + LIMIT_SLACK_MS);
  }

  function isWhollyInView(): boolean {
    const box = digits.getBoundingClientRect();
    return box.top >= 0 && box.bottom <= view.innerHeight;
  }

  function begin() {
    const block = digits.closest(`[${REVEAL_WAITING}]`);
    if (block === null) {
      count();
      return;
    }
    state = "deferred";
    stopWatch = whenRevealed(block, () => {
      stopWatch = null;
      if (state !== "deferred") return;
      state = "primed";
      if (isWhollyInView()) count();
    });
  }

  unsubscribeCalm = calm.subscribe(() => {
    if (calm.getSnapshot().calm) finish();
  });

  // The screen and one more below it.
  const reach = createObserver(
    (entries) => {
      const entry = entries[entries.length - 1];
      if (entry === undefined || state === "counting" || state === "done") {
        return;
      }
      const box = entry.boundingClientRect;
      if (entry.isIntersecting) {
        if (state === "waiting" && box.top >= view.innerHeight) {
          state = "primed";
          write(digits, formatWhole(0));
        }
        return;
      }
      if (box.bottom <= 0) {
        finish();
        return;
      }
      stopWatch?.();
      stopWatch = null;
      state = "waiting";
      write(digits, exact);
    },
    { rootMargin: "0px 0px 100% 0px" },
  );
  const whole = createObserver(
    (entries) => {
      const entry = entries[entries.length - 1];
      if (
        entry === undefined ||
        !entry.isIntersecting ||
        entry.intersectionRatio < WHOLE_RATIO
      ) {
        return;
      }
      if (state === "waiting" || state === "primed") begin();
    },
    { threshold: [WHOLE_RATIO, 1] },
  );
  // A jump from further down than reach sees to above the screen changes
  // nothing for reach, out of its view before and after, so it never calls
  // back: this one sees every way past.
  const above = createObserver(
    (entries) => {
      const entry = entries[entries.length - 1];
      if (entry === undefined || state === "counting") return;
      if (entry.isIntersecting && entry.boundingClientRect.bottom <= 0) {
        finish();
      }
    },
    { rootMargin: ABOVE_MARGIN },
  );
  observers.push(reach, whole, above);
  for (const observer of [reach, whole, above]) {
    // One of them may have ended it already.
    if (observers.includes(observer)) observer.observe(digits);
  }

  return finish;
}
