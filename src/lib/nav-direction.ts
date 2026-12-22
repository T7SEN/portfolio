import type { StudySlug } from "@/content/types";
import type { Tier } from "@/engine/types";

import type { TierSnapshot } from "./tier-store";

/** A move to a page or a study further in: the content slides in from the inline end. */
export type NavDirection = "nav-forward" | "nav-back";

/**
 * How a study opens (REQ-MOT-02). reform: the live field re-forms the study
 * from its home row, so neither its title nor its frame morphs. morph: the
 * title, and the frame where both ends are on screen, morph into the study
 * page. fade: calm mode or reduced motion, nothing moves.
 */
export type StudyOpening = "reform" | "morph" | "fade";

// The bar's order, then the footer's last pages (REQ-MOT-01). Home is the
// one page at the top; the rest are one level in, and studies two.
const PAGE_ORDER = ["/", "/work", "/about", "/contact", "/privacy", "/v1"];

/**
 * The study order, kept here rather than read from src/content, so that a
 * link's types bring no study text into a page's first load. A unit test
 * holds it equal to studySlugs.
 */
export const STUDY_ORDER = [
  "making-of",
  "coup-online",
  "archelab",
  "t7sen-url",
  "systemseven",
] as const satisfies readonly StudySlug[];

type Place = { depth: number; rank: number; study: StudySlug | null };

const STUDY_PATH = /^\/work\/([^/]+)$/;

function isStudySlug(slug: string): slug is StudySlug {
  return (STUDY_ORDER as readonly string[]).includes(slug);
}

/** The path a link or address leads to, without its query or fragment. */
export function pathOf(href: string | null): string | null {
  if (href === null || !href.startsWith("/") || href.startsWith("//")) {
    return null;
  }
  const path = href.split(/[?#]/)[0] ?? "/";
  return path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
}

function placeOf(path: string | null): Place | null {
  if (path === null) return null;
  const rank = PAGE_ORDER.indexOf(path);
  if (rank >= 0) return { depth: path === "/" ? 0 : 1, rank, study: null };
  const slug = STUDY_PATH.exec(path)?.[1];
  if (slug === undefined || !isStudySlug(slug)) return null;
  return { depth: 2, rank: STUDY_ORDER.indexOf(slug), study: slug };
}

/**
 * Deeper is forward and shallower back; between pages of one depth the
 * bar's order decides, and between studies the study order. Null for a move
 * that stays on the page or touches a path the site does not list.
 */
export function navDirection(
  from: string | null,
  to: string | null,
): NavDirection | null {
  const fromPath = pathOf(from);
  const toPath = pathOf(to);
  if (fromPath === toPath) return null;
  const start = placeOf(fromPath);
  const end = placeOf(toPath);
  if (start === null || end === null) return null;
  const isForward =
    end.depth === start.depth ? end.rank > start.rank : end.depth > start.depth;
  return isForward ? "nav-forward" : "nav-back";
}

/**
 * The one rule both the links and the field follow for a move into a
 * study. Null when the move does not open a study. tier: the tier whose
 * field has drawn, or null (drawnTier).
 */
export function studyOpening(
  from: string | null,
  to: string | null,
  tier: Tier | null,
  calm: boolean,
): StudyOpening | null {
  const fromPath = pathOf(from);
  const toPath = pathOf(to);
  if (fromPath === toPath || (placeOf(toPath)?.study ?? null) === null) {
    return null;
  }
  if (calm) return "fade";
  return fromPath === "/" && (tier === 1 || tier === 2) ? "reform" : "morph";
}

type NavState = {
  /** The tier whose field has drawn, or null (drawnTier). */
  tier: Tier | null;
  calm: boolean;
};

/**
 * The transition types for a move from one page to another, for Link's
 * transitionTypes and router.push: the direction, and for a study the way it
 * opens, "reform-<slug>" or "open-<slug>", or on leaving one for another
 * page "close-<slug>", so its title can morph back. In calm only the
 * direction goes, which the stylesheet turns into a fade.
 */
export function navTypes(
  from: string | null,
  to: string | null,
  { tier, calm }: NavState,
): string[] {
  const types: string[] = [];
  const direction = navDirection(from, to);
  if (direction !== null) types.push(direction);

  const fromPath = pathOf(from);
  const toPath = pathOf(to);
  if (fromPath === toPath) return types;
  const start = placeOf(fromPath);
  const end = placeOf(toPath);

  const opening = studyOpening(from, to, tier, calm);
  if (end?.study && opening !== null) {
    if (opening !== "fade") {
      types.push(`${opening === "reform" ? "reform" : "open"}-${end.study}`);
    }
  } else if (!calm && start?.study && end !== null && end.study === null) {
    types.push(`close-${start.study}`);
  }
  return types;
}

/** The tier to pass as drawn: only once its field or still is on screen. */
export function drawnTier(
  snapshot: Pick<TierSnapshot, "tier" | "ready">,
): Tier | null {
  return snapshot.ready ? snapshot.tier : null;
}

/**
 * The one type of a move begun in the menu [T7SEN, 22 Nov 2026] (D-227):
 * the new page draws under the menu and the menu's own close reveals it,
 * so the pages themselves animate nothing (PAGE_MOVES), and globals.css
 * hides any picture the move still takes, which would draw over the menu.
 */
export const MENU_MOVE: readonly string[] = ["menu"];

/**
 * Each page's content sits in one ViewTransition (every page.tsx under
 * src/app): the enter and exit classes by the move's type. A move with no
 * type crossfades; a move from the menu animates nothing, since React's
 * "none" wins over every other class; anything that is not a move between
 * pages animates nothing (the ViewTransition's default "none"). A browser
 * back or forward starts no view transition at all: React commits a
 * transition begun in a popstate event at once, so the page changes at once.
 */
export const PAGE_MOVES = {
  "nav-forward": "nav-forward",
  "nav-back": "nav-back",
  menu: "none",
  default: "nav-fade",
} as const;

export type MorphPart = "title" | "picture";

/**
 * The props of a study's morph pair: one name per study and part, shared
 * only for that study's open and close types, so two equal names never meet
 * and a re-form or a calm move morphs nothing (REQ-MOT-02).
 */
export function studyMorph(slug: StudySlug, part: MorphPart) {
  const className = part === "title" ? "morph" : "morph morph-picture";
  return {
    name: `study-${part}-${slug}`,
    share: {
      [`open-${slug}`]: className,
      [`close-${slug}`]: className,
      default: "none",
    },
    default: "none",
  } as const;
}

/**
 * The classes of the box a morphing title wraps its words in: a box that
 * fits the words, since a morph between two block headings of different
 * widths stretches the words, and never wider than its column.
 */
export const MORPH_WORDS = "inline-block max-w-full align-top";
