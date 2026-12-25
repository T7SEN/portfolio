import {
  CARRY_MARGIN_MS,
  CARRY_REVEAL_FROM_MS,
  CARRY_REVEAL_MS,
  carryStore,
  type CarryStore,
  type CarryTarget,
} from "@/lib/carry";

import type { MeasureView } from "./carry-measure";

/**
 * The study page's title words (full-study.tsx, short-study.tsx) and its
 * picture's box (study-screenshot.tsx).
 */
export const TITLE_SELECTOR = "[data-carry-title]";
export const PICTURE_SELECTOR = "[data-carry-picture]";

const STUDY_PATH = /^\/work\/[^/]+$/;

type MeasureModule = Pick<typeof import("./carry-measure"), "measureTarget">;

let measuring: Promise<MeasureModule> | null = null;

/**
 * The measure's code, loaded once by dynamic import: the island asks for it
 * as soon as a live field has drawn, so it is in hand before a study is
 * opened from home, and it stays out of every page's first load. A failed
 * load is asked again next time.
 */
export function loadMeasure(): Promise<MeasureModule> {
  measuring ??= import("./carry-measure").catch((error: unknown) => {
    measuring = null;
    throw error;
  });
  return measuring;
}

export type ReformView = MeasureView &
  Pick<
    Window,
    | "requestAnimationFrame"
    | "cancelAnimationFrame"
    | "setTimeout"
    | "clearTimeout"
  > & { document: Pick<Document, "querySelector"> };

type Held = {
  element: HTMLElement;
  opacity: string;
  transition: string;
  hadStyle: boolean;
  isShown: boolean;
};

// Only the element's own opacity changes, and its transition while it fades
// back: nothing moves, nothing leaves the accessibility tree.
function hide(element: HTMLElement): Held {
  const held = {
    element,
    opacity: element.style.opacity,
    transition: element.style.transition,
    hadStyle: element.hasAttribute("style"),
    isShown: false,
  };
  element.style.opacity = "0";
  return held;
}

// The element as the page rendered it, down to a style attribute it lacked.
function restore({ element, opacity, transition, hadStyle }: Held) {
  element.style.opacity = opacity;
  element.style.transition = transition;
  if (!hadStyle && element.style.length === 0) element.removeAttribute("style");
}

type Store = Pick<CarryStore, "getSnapshot" | "subscribe" | "reform">;

/**
 * One re-form on a study page (REQ-MOT-02): the real title and picture are
 * held hidden from the first frame, measured on the frame after the page
 * rendered, when its scroll is at the top, and sent; they fade in under the
 * particles as they land. Anything else (a refusal, the wait's time limit,
 * a picture below the first screen, the measure's code failing to load)
 * shows them again over the same fade. The returned stop shows them at once
 * and removes every frame, timer and listener.
 */
function startReform(
  id: number,
  store: Store,
  view: ReformView,
  load: () => Promise<MeasureModule>,
): () => void {
  const title = view.document.querySelector<HTMLElement>(TITLE_SELECTOR);
  if (title === null) {
    store.reform(id, null);
    return () => undefined;
  }
  const picture = view.document.querySelector<HTMLElement>(PICTURE_SELECTOR);
  const held = [title, picture].flatMap((element) =>
    element === null ? [] : [hide(element)],
  );
  const timers = new Set<number>();
  let frame: number | null = null;
  let isStopped = false;

  const later = (run: () => void, ms: number) => {
    const timer = view.setTimeout(() => {
      timers.delete(timer);
      run();
    }, ms);
    timers.add(timer);
  };

  const reveal = (items: Held[]) => {
    const due = items.filter((item) => !item.isShown);
    if (due.length === 0) return;
    for (const item of due) {
      item.isShown = true;
      item.element.style.transition = `opacity ${CARRY_REVEAL_MS}ms ease-out`;
      item.element.style.opacity = item.opacity;
    }
    later(() => due.forEach(restore), CARRY_REVEAL_MS + CARRY_MARGIN_MS);
  };

  const answer = (target: CarryTarget | null) => {
    if (isStopped) return;
    if (!store.reform(id, target) || target === null) {
      reveal(held);
      return;
    }
    if (target.picture === null) {
      reveal(held.filter((item) => item.element === picture));
    }
    later(() => reveal(held), CARRY_REVEAL_FROM_MS);
  };

  // The fallback to a scatter, a move away or the hold's end all show the
  // title and picture, whichever comes first.
  const unsubscribe = store.subscribe(() => {
    const { hold, id: current } = store.getSnapshot();
    const isOurs = current === id && (hold === "await" || hold === "reform");
    if (!isOurs) reveal(held);
  });
  frame = view.requestAnimationFrame(() => {
    frame = null;
    void load()
      .then(({ measureTarget }) => measureTarget(title, picture, view))
      .catch(() => null)
      .then(answer);
  });

  return () => {
    isStopped = true;
    unsubscribe();
    if (frame !== null) view.cancelAnimationFrame(frame);
    timers.forEach((timer) => view.clearTimeout(timer));
    timers.clear();
    held.forEach(restore);
  };
}

export type ReformOptions = {
  store?: Store;
  view?: ReformView;
  load?: () => Promise<MeasureModule>;
};

/**
 * On a study page, answers the re-form the field waits for after a move
 * from home (lib/carry.ts, hold "await"). Any other route does nothing.
 * Returns the stop for the route's change or the island's unmount.
 */
export function watchReform(
  pathname: string,
  { store = carryStore, view = window, load = loadMeasure }: ReformOptions = {},
): () => void {
  if (!STUDY_PATH.test(pathname)) return () => undefined;
  let stop: (() => void) | null = null;
  let answered = -1;
  const check = () => {
    const { hold, id } = store.getSnapshot();
    if (stop !== null || hold !== "await" || id === answered) return;
    answered = id;
    stop = startReform(id, store, view, load);
  };
  const unsubscribe = store.subscribe(check);
  check();
  return () => {
    unsubscribe();
    stop?.();
    stop = null;
  };
}
