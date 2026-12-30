import { partInView } from "@/lib/part-in-view";

/** Less than this is a hand's tremor or a settling page, not a turn, px. */
export const BAR_TURN_PX = 4;

/** Where the visitor is: "02 / Work", or "Coup Online study / Approach". */
export type BarPlaceWords = {
  /** A chapter's number, or the page's name; null where the name says it. */
  lead: { kind: "number" | "page"; text: string } | null;
  name: string;
};

export type BarPart = {
  id: string;
  top: number;
  name: string;
  number: string | null;
};

/**
 * The words for a place: the part being read, by the same rule as a page's
 * own list of parts (part-in-view.ts), so the two never disagree; above the
 * first part, the page's name alone.
 */
export function placeWords(
  page: string | null,
  parts: readonly BarPart[],
  screenHeight: number,
  atEnd: boolean,
): BarPlaceWords | null {
  const id = partInView(parts, screenHeight, atEnd);
  const part = parts.find((each) => each.id === id);
  if (part === undefined) {
    return page === null ? null : { lead: null, name: page };
  }
  if (part.number !== null) {
    return { lead: { kind: "number", text: part.number }, name: part.name };
  }
  // The privacy page's first part has the page's own name.
  if (page === null || page === part.name) {
    return { lead: null, name: part.name };
  }
  return { lead: { kind: "page", text: page }, name: part.name };
}

/** The most of the screen's height the bar may take while it holds. */
export const BAR_MOST = 0.25;

/**
 * Whether the bar may hold on screen: in one row, and in no more than
 * BAR_MOST of the height. With large text on a small screen its controls wrap
 * under the mark, and a bar like that would cover the page being read (WCAG
 * 1.4.10), so it scrolls away with the page instead.
 */
export function mayHold(
  isWrapped: boolean,
  shownHeight: number,
  screenHeight: number,
): boolean {
  return !isWrapped && shownHeight <= screenHeight * BAR_MOST;
}

/** The bar's last turning point, and whether it is out of the way there. */
export type BarTravel = { y: number; isAway: boolean };

/**
 * The bar's next state at a scroll position: away on the way down, back on
 * the first move up, and always there while the page's own top still shows.
 * The position is held inside the page first: Safari's bounce at the page's
 * end runs past it and back, which is not the visitor scrolling up.
 */
export function travel(
  last: BarTravel,
  scrollY: number,
  maxScroll: number,
  barHeight: number,
): BarTravel {
  const y = Math.min(Math.max(scrollY, 0), Math.max(maxScroll, 0));
  if (y <= barHeight) return { y, isAway: false };
  if (Math.abs(y - last.y) <= BAR_TURN_PX) return last;
  return { y, isAway: y > last.y };
}
