// The scroll rail's numbers, with no DOM, so each rule is tested on its own
// (scroll-rail-session.ts draws them; D-228, REQ-MOT-08).

/** The rail's insets: under the bar, and above the page's foot, in CSS px. */
export const RAIL_TOP_PX = 76;
/** The bar is taller from 1024 px (lg:py-7), so the rail starts lower. */
export const RAIL_TOP_WIDE_PX = 104;
export const RAIL_WIDE_QUERY = "(width >= 64rem)";
export const RAIL_BOTTOM_PX = 28;

/** The thumb is never shorter than this, however long the page. */
export const RAIL_MIN_THUMB_PX = 40;

/** Two names beside the rail keep at least this much apart. */
export const RAIL_LABEL_GAP_PX = 22;

/** How long the rail stays at full strength after the page last moved. */
export const RAIL_SHOWN_MS = 1200;

/** A pointer this close to the rail's edge brings the rail up. */
export const RAIL_EDGE_PX = 40;

/** Below this the pointer is over the bar, which keeps the rail at rest. */
export const RAIL_EDGE_TOP_PX = 90;

/** Within this of the end, the page counts as scrolled to its end. */
export const RAIL_END_PX = 1;

/** Where the page stands, all in CSS px. */
export type RailPage = {
  scrollY: number;
  viewHeight: number;
  pageHeight: number;
  /** The track's own height on the screen. */
  trackHeight: number;
};

/** A stretch of the page by its document top and bottom, in CSS px. */
export type RailSpan = { top: number; bottom: number };

export type RailTone = "field" | "read" | "light";

/** A stretch of the page with the tone the rail takes over it. */
export type RailToneSpan = RailSpan & { tone: Exclude<RailTone, "light"> };

function finite(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(finite(value), low), Math.max(low, high));
}

/** How far the page can scroll; 0 when it all fits on the screen. */
export function maxScroll({ viewHeight, pageHeight }: RailPage): number {
  return Math.max(0, finite(pageHeight) - finite(viewHeight));
}

/** The rail shows only on a page taller than the screen. */
export function canScroll(page: RailPage): boolean {
  return maxScroll(page) > RAIL_END_PX && page.trackHeight > 0;
}

/**
 * The thumb's height: the share of the page the screen shows, as a native
 * scrollbar draws it, never under RAIL_MIN_THUMB_PX nor over the track.
 */
export function thumbHeight(page: RailPage): number {
  const track = Math.max(0, finite(page.trackHeight));
  const share =
    page.pageHeight > 0 ? finite(page.viewHeight) / page.pageHeight : 1;
  return clamp(track * share, Math.min(RAIL_MIN_THUMB_PX, track), track);
}

/** The thumb's top within the track for where the page stands. */
export function thumbTop(page: RailPage, thumb: number): number {
  const most = maxScroll(page);
  if (most <= 0) return 0;
  const room = Math.max(0, page.trackHeight - thumb);
  return clamp(page.scrollY / most, 0, 1) * room;
}

/** The scroll that puts the thumb's top at `top`: a drag's inverse. */
export function scrollForThumb(
  top: number,
  page: RailPage,
  thumb: number,
): number {
  const room = page.trackHeight - thumb;
  if (room <= 0) return 0;
  return clamp(top / room, 0, 1) * maxScroll(page);
}

/**
 * The line a part has to pass to be the one the visitor is in, as a
 * document y: the middle of the screen, sliding to its foot over the last
 * half screen of scroll (all of it, on a page shorter than that), so a
 * short last part still lights once the page reaches its end, and the top
 * of any page starts at the middle.
 */
export function readingLine(page: RailPage): number {
  const most = maxScroll(page);
  const y = clamp(page.scrollY, 0, most);
  const half = finite(page.viewHeight) / 2;
  const start = Math.max(0, most - half);
  const end = most > start ? clamp((y - start) / (most - start), 0, 1) : 0;
  return y + half + Math.max(0, half - RAIL_END_PX) * end;
}

/**
 * Where a part's mark sits on the track: the thumb's middle passes it as
 * the part's top reaches the middle of the screen. Where the thumb keeps
 * its true size this is the part's place in the page, scaled to the track.
 */
export function markY(partTop: number, page: RailPage, thumb: number): number {
  const most = maxScroll(page);
  const track = Math.max(0, finite(page.trackHeight));
  if (most <= 0) return 0;
  const room = Math.max(0, track - thumb);
  const share = (finite(partTop) - finite(page.viewHeight) / 2) / most;
  return clamp(share * room + thumb / 2, 0, track);
}

/**
 * The parts the visitor is in: the last part whose top the reading line has
 * passed, with any part that starts level with it (two columns side by
 * side). Tops come in page order. Empty above the first part.
 */
export function currentParts(tops: readonly number[], line: number): number[] {
  let last = -1;
  for (let index = 0; index < tops.length; index += 1) {
    if ((tops[index] ?? Infinity) <= line) last = index;
  }
  if (last < 0) return [];
  const top = tops[last] ?? 0;
  const level: number[] = [];
  tops.forEach((other, index) => {
    if (Math.abs(other - top) < 2) level.push(index);
  });
  return level;
}

/**
 * Moves the names beside the rail apart so none overlaps the next, keeping
 * each as near its mark as the track allows. Takes and returns centres in
 * page order.
 */
export function spreadLabels(
  ys: readonly number[],
  height: number,
  gap: number = RAIL_LABEL_GAP_PX,
): number[] {
  const low = gap / 2;
  const high = Math.max(low, height - gap / 2);
  const out = ys.map((y) => clamp(y, low, high));
  for (let index = 1; index < out.length; index += 1) {
    out[index] = Math.max(out[index] ?? 0, (out[index - 1] ?? 0) + gap);
  }
  for (let index = out.length - 1; index >= 0; index -= 1) {
    const next = index + 1 < out.length ? (out[index + 1] ?? high) - gap : high;
    out[index] = Math.max(low, Math.min(out[index] ?? 0, next));
  }
  return out;
}

/**
 * True while one of these stretches fills the whole screen: a held screen,
 * whose page stands still while the scroll runs on (the field chapter), or
 * the making-of's slide while it holds the cards.
 */
export function fillsScreen(
  spans: readonly RailSpan[],
  scrollY: number,
  viewHeight: number,
): boolean {
  return spans.some(
    ({ top, bottom }) =>
      top <= scrollY + RAIL_END_PX &&
      bottom >= scrollY + viewHeight - RAIL_END_PX,
  );
}

/**
 * The rail's tone at a document y: dark over a light picture, so it shows
 * on it; the glow over the field; the paper colour on reading parts.
 */
export function toneAt(
  y: number,
  tones: readonly RailToneSpan[],
  lights: readonly RailSpan[],
): RailTone {
  if (lights.some(({ top, bottom }) => y >= top && y <= bottom)) {
    return "light";
  }
  const span = tones.find(({ top, bottom }) => y >= top && y < bottom);
  return span?.tone ?? "read";
}
