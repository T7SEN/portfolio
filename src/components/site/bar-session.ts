import {
  BAR_AWAY,
  BAR_LIVE,
  BAR_NUMBER_ATTRIBUTE,
  BAR_PAGE_ATTRIBUTE,
  BAR_STUCK,
} from "./bar-marks";
import {
  type BarPart,
  type BarPlaceWords,
  type BarTravel,
  mayHold,
  placeWords,
  travel,
} from "./bar-place";

/** Words, and the side they come in from: below on the way down the page. */
export type BarPlaceShown = { words: BarPlaceWords | null; from: BarSide };
export type BarSide = "below" | "above";

export type BarSession = {
  /** A new page: the bar is there, and reads the page again. */
  arrive(): void;
  stop(): void;
};

const RAIL_PART = "data-rail-part";

const isSame = (a: BarPlaceWords | null, b: BarPlaceWords | null) =>
  a?.name === b?.name && a?.lead?.text === b?.lead?.text;

/**
 * Holds the bar on screen and says where the page is. It only reads the
 * scroll, passively and once a frame, so it can neither stop nor move it.
 * While a control in the bar has the keyboard's focus or the sound panel is
 * open, the bar's style keeps it in place whatever this sets (globals.css).
 * Where it would cover too much of the page it does not hold at all: it stays
 * at the page's top, as it does with no script.
 */
export function startBar(
  bar: HTMLElement,
  onPlace: (shown: BarPlaceShown) => void,
): BarSession {
  const doc = bar.ownerDocument;
  const root = doc.documentElement;
  const view = doc.defaultView ?? window;
  let last: BarTravel = { y: view.scrollY, isAway: false };
  let words: BarPlaceWords | null = null;
  let readY = view.scrollY;
  let frame = 0;
  let cut = 0;
  let isHeld = false;
  let isResized = true;

  const flag = (name: string, on: boolean) => {
    if (bar.hasAttribute(name) !== on) bar.toggleAttribute(name, on);
  };

  function parts(): BarPart[] {
    const all = doc.querySelectorAll<HTMLElement>(`main [${RAIL_PART}]`);
    return [...all].map((element) => ({
      id: element.id,
      top: element.getBoundingClientRect().top,
      name: element.getAttribute(RAIL_PART) ?? "",
      number: element.getAttribute(BAR_NUMBER_ATTRIBUTE),
    }));
  }

  // The controls stand beside the mark, or under it once the row wraps; the
  // list of controls can wrap by itself on the narrowest screens.
  function isWrapped(): boolean {
    const mark = bar.querySelector("a")?.getBoundingClientRect();
    if (mark === undefined) return false;
    return [...bar.querySelectorAll("nav > ul > li")].some(
      (item) => item.getBoundingClientRect().top >= mark.bottom,
    );
  }

  /** The padding the held bar keeps past the screen's edge, px. */
  function cutOf(): number {
    const cut = Number.parseFloat(
      view.getComputedStyle(root).getPropertyValue("--bar-cut"),
    );
    return Number.isFinite(cut) ? cut : 0;
  }

  // Only a new size can change it: the text's, the bar's or the screen's.
  function fit() {
    cut = cutOf();
    const shown = bar.offsetHeight - 2 * cut;
    isHeld = mayHold(isWrapped(), shown, root.clientHeight);
    flag(BAR_LIVE, isHeld);
  }

  function read() {
    frame = 0;
    if (isResized) {
      isResized = false;
      fit();
    }
    if (!isHeld) {
      flag(BAR_STUCK, false);
      flag(BAR_AWAY, false);
      return;
    }
    const y = view.scrollY;
    const most = root.scrollHeight - view.innerHeight;
    last = travel(last, y, most, bar.offsetHeight);
    // Stuck once the padding it keeps above the screen's edge has gone.
    flag(BAR_STUCK, y > cut + 1);
    flag(BAR_AWAY, last.isAway);

    const page =
      doc
        .querySelector(`main [${BAR_PAGE_ATTRIBUTE}]`)
        ?.getAttribute(BAR_PAGE_ATTRIBUTE) ?? null;
    const next = placeWords(
      page,
      parts(),
      view.innerHeight,
      y > 0 && y >= most - 2,
    );
    const from: BarSide = y < readY ? "above" : "below";
    readY = y;
    if (isSame(next, words)) return;
    words = next;
    onPlace({ words, from });
  }

  const queue = () => {
    if (frame === 0) frame = view.requestAnimationFrame(read);
  };

  const resize = () => {
    isResized = true;
    queue();
  };
  // Larger text changes the bar's own size with no resize of the window.
  const sizes =
    typeof ResizeObserver === "undefined" ? null : new ResizeObserver(resize);

  fit();
  sizes?.observe(bar);
  view.addEventListener("scroll", queue, { passive: true });
  view.addEventListener("resize", resize);
  queue();

  return {
    arrive() {
      last = { y: view.scrollY, isAway: false };
      queue();
    },
    stop() {
      if (frame !== 0) view.cancelAnimationFrame(frame);
      view.removeEventListener("scroll", queue);
      view.removeEventListener("resize", resize);
      sizes?.disconnect();
      for (const name of [BAR_LIVE, BAR_STUCK, BAR_AWAY]) {
        bar.removeAttribute(name);
      }
    },
  };
}
