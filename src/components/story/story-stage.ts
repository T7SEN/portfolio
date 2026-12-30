import type { Stage, Stages } from "@/engine/types";

import { middleSpan, readStoryElements } from "./story-dom";
import { rowInView } from "./story-progress";
import type { ClearRect, PageRect } from "./story-veil";

// What the scroll story measures from the page's layout for the field: the
// stages (types.ts), the study frames and every line of the page's text, for
// the veil's plates (story-veil.ts). Measured when the story starts and again
// on every ScrollTrigger refresh, which follows a resize and late fonts.
//
// Boxes are kept in page coordinates. The field's canvas is fixed behind the
// page, so a stage is a place on the screen: a box moved by a scroll
// position, in normalised device coordinates with y up. Reading the box
// itself is direction free, so a layout mirrored right to left gives
// mirrored stages with nothing to swap. The page never scrolls sideways
// (story-veil.ts keeps the plates inside it), so only the vertical scroll
// moves a box on the screen.

/** The dot stays this far inside the screen's top and bottom. */
const DOT_LIMIT = 0.9;

export type PageLayout = {
  /**
   * The stages that keep one place on the screen: the hero's dot where the
   * screen shows it at the top of the page. The work stage moves with the
   * scroll (stagesAt). The contact sky has its own band and no stage
   * (D-146).
   */
  stages: Stages;
  /**
   * Each study row's frame in page coordinates, in step order, with its
   * corner radius; null for a row without one.
   */
  frames: Array<ClearRect | null>;
  /** The width of the screen the field's canvas fills, px. */
  width: number;
  /** Every visible line of text, in page coordinates. */
  lines: PageRect[];
  /**
   * Where the page's own content ends, in page coordinates: the body's
   * bottom, which absolutely placed plates never move. Left out where
   * nothing is laid out (a unit test).
   */
  end?: number;
};

export type LayoutView = Pick<
  Window,
  "scrollX" | "scrollY" | "innerHeight" | "getComputedStyle"
> & {
  document: Pick<Document, "documentElement" | "body" | "createRange">;
};

/** Where the page is and what the field shows, for the work stage. */
export type StageScroll = {
  /** The scroll position, px. */
  position: number;
  /** The screen's height now, px. */
  height: number;
  /** The study row in view (story-progress.ts, rowInView). */
  row: number;
  /**
   * Calm mode or reduced motion. The field then draws one still per study,
   * so the work stage stays where the frame shows when its middle is at the
   * screen's middle and scrolling moves nothing (REQ-A11Y-03).
   */
  calm: boolean;
  /**
   * How far the row's frame is lifted now by its hover, px, negative going
   * up (frameLift): the shape rises with the frame (REQ-MOT-04). 0 or left
   * out at rest; calm never lifts.
   */
  lift?: number;
};

function clamp(value: number, limit: number) {
  return Math.min(Math.max(value, -limit), limit);
}

/** An element's box in page coordinates. */
export function pageRect(
  element: Element,
  view: Pick<LayoutView, "scrollX" | "scrollY">,
): PageRect {
  const rect = element.getBoundingClientRect();
  return {
    top: rect.top + view.scrollY,
    bottom: rect.bottom + view.scrollY,
    left: rect.left + view.scrollX,
    right: rect.right + view.scrollX,
  };
}

/**
 * A study frame's lift now: the vertical part of its translate, which its
 * hover animates (study-row.tsx), px; 0 at rest. Read from the computed
 * style, which costs a style read and no layout.
 */
export function frameLift(
  frame: Element,
  view: Pick<Window, "getComputedStyle">,
): number {
  const translate = view.getComputedStyle(frame).translate || "none";
  const y = Number.parseFloat(translate.split(" ")[1] ?? "0");
  return Number.isFinite(y) ? y : 0;
}

/** A box with an area: an element that is not laid out has none. */
export function hasArea(box: PageRect) {
  return box.right - box.left > 0 && box.bottom - box.top > 0;
}

/**
 * A box on the page as the screen shows it with the page scrolled to
 * scrollY, as a stage: its centre and its halves, the whole screen being
 * 1 and 1. Undefined for a screen with no size.
 */
export function screenStage(
  box: PageRect,
  scrollY: number,
  width: number,
  height: number,
): Stage | undefined {
  if (!(width > 0) || !(height > 0)) return undefined;
  return {
    x: (box.left + box.right) / width - 1,
    y: 1 - (box.top + box.bottom - 2 * scrollY) / height,
    halfWidth: (box.right - box.left) / width,
    halfHeight: (box.bottom - box.top) / height,
  };
}

/**
 * The hero's dot: the centre of the empty box marked data-stage="dot", its
 * halves the halo's reach, as the screen shows it at the top of the page.
 * The canvas is fixed, so the dot keeps that place while the hero scrolls
 * away, and the bloom grows from there.
 */
function measureDot(
  root: ParentNode,
  view: LayoutView,
  width: number,
): Stage | undefined {
  const element = root.querySelector('[data-stage="dot"]');
  if (element === null) return undefined;
  const box = pageRect(element, view);
  if (!hasArea(box)) return undefined;
  const stage = screenStage(box, 0, width, view.innerHeight);
  return stage && { ...stage, y: clamp(stage.y, DOT_LIMIT) };
}

/** Each study row's frame, data-stage="frame" inside its data-work-step. */
function measureFrames(
  root: ParentNode,
  view: LayoutView,
): Array<ClearRect | null> {
  return readStoryElements(root).steps.map((step) => {
    const frame = step.querySelector('[data-stage="frame"]');
    if (frame === null) return null;
    // The frame where it rests: a measure taken during a hover leaves its
    // lift out, since the work stage adds the lift on every frame.
    const lift = frameLift(frame, view);
    const lifted = pageRect(frame, view);
    const box = {
      ...lifted,
      top: lifted.top - lift,
      bottom: lifted.bottom - lift,
    };
    if (!hasArea(box)) return null;
    const radius = Number.parseFloat(
      view.getComputedStyle(frame).borderTopLeftRadius,
    );
    return { ...box, radius: Number.isFinite(radius) ? radius : 0 };
  });
}

// The elements whose whole box counts as text, as the contrast spec counts
// them: a short last line still has its paragraph's width behind it.
const TEXT_ELEMENTS =
  "h1, h2, h3, h4, h5, h6, p, a, button, label, dt, dd, figcaption, blockquote";

/**
 * The box that holds a run of text: an element marked data-plate="box"
 * round it, else its outermost text element (a link in a paragraph is
 * covered by the paragraph, a title's split words by the title), else the
 * list item it sits in directly, else null for the run's own line boxes.
 */
function holderOf(text: Node, body: Element): Element | null {
  const marked = text.parentElement?.closest('[data-plate="box"]');
  if (marked) return marked;
  let outermost: Element | null = null;
  for (
    let element = text.parentElement;
    element !== null && element !== body;
    element = element.parentElement
  ) {
    if (element.matches(TEXT_ELEMENTS)) outermost = element;
  }
  return outermost ?? text.parentElement?.closest("li") ?? null;
}

/**
 * Every box of visible text on the page, in page coordinates. Visually
 * hidden text (the scene lines, sr-only) is left out by its size: it is
 * clipped to a single pixel. Text with its own plate is left out too, and
 * so is text in a box fixed to the screen or stuck to it.
 */
function measureLines(view: LayoutView): PageRect[] {
  const { body } = view.document;
  const lines: PageRect[] = [];
  const held = new Set<Element>();
  // Text in a box fixed to the screen, or stuck to it while its block scrolls,
  // has no place in page coordinates: a plate laid where it was measured stays
  // there as the page moves. The skip link, fixed above the screen until it
  // takes focus, was measured at the page's end while the page shrank (a
  // shorter window, a phone's layout and back), and its plate, past the new
  // end, held the page long. Such text brings its own surface (the skip link,
  // the menu, the palette) or its own plate.
  //
  // The site's bar is the one exception: it holds on screen over a ground of
  // its own, and at the page's top, where it has none, its words need the
  // plate they stand on. So they are measured where the bar lies in the page,
  // its very start, wherever it is on screen now.
  const bar = body.querySelector('[data-part="site-bar"]');
  const barTop = bar === null ? 0 : bar.getBoundingClientRect().top;
  const pinned = new Map<Element, boolean>();
  const isPinned = (element: Element | null): boolean => {
    if (element === null || element === body || element === bar) return false;
    const known = pinned.get(element);
    if (known !== undefined) return known;
    const { position } = view.getComputedStyle(element);
    const result =
      position === "fixed" ||
      position === "sticky" ||
      isPinned(element.parentElement);
    pinned.set(element, result);
    return result;
  };
  const walker = body.ownerDocument.createTreeWalker(
    body,
    NodeFilter.SHOW_TEXT,
  );
  const range = view.document.createRange();
  const add = (
    rect: Pick<DOMRect, "top" | "bottom" | "left" | "right">,
    toPage: number,
  ) => {
    if (rect.right - rect.left <= 1 || rect.bottom - rect.top <= 1) return;
    lines.push({
      top: rect.top + toPage,
      bottom: rect.bottom + toPage,
      left: rect.left + view.scrollX,
      right: rect.right + view.scrollX,
    });
  };
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if ((node.textContent ?? "").trim() === "") continue;
    const parent = node.parentElement;
    if (parent === null || parent.closest("[data-scene]") !== null) continue;
    // Text that holds on screen while the page scrolls brings its own plate
    // (home/held-plate.tsx): a plate laid in page coordinates could not
    // follow it.
    if (parent.closest('[data-plate="own"]') !== null) continue;
    // Text that is not the page's own takes no plate: the loader's cover,
    // gone once it lifts, and the sky's name, which moves with the pointer
    // and keeps its own halo (D-146).
    if (parent.closest('[data-plate="none"]') !== null) continue;
    if (isPinned(parent)) continue;
    const toPage = bar?.contains(parent) ? -barTop : view.scrollY;
    const holder = holderOf(node, body);
    if (holder !== null) {
      if (held.has(holder)) continue;
      held.add(holder);
      add(holder.getBoundingClientRect(), toPage);
      continue;
    }
    // A DOM without layout (a unit test) has no line boxes to read.
    if (typeof range.getClientRects !== "function") continue;
    range.selectNodeContents(node);
    for (const rect of range.getClientRects()) add(rect, toPage);
  }
  return lines;
}

/**
 * The work stage: the frame of the study row in view, where the screen
 * shows it now, so the shape forms inside the frame and follows it as the
 * page scrolls (REQ-SCR-01). In calm, the frame where it shows with its
 * middle at the screen's middle. Undefined when the row has no frame.
 */
export function workStage(
  layout: Pick<PageLayout, "frames" | "width">,
  { position, height, row, calm, lift = 0 }: StageScroll,
): Stage | undefined {
  const rest = layout.frames[row] ?? null;
  if (rest === null) return undefined;
  const scrollY = calm ? (rest.top + rest.bottom - height) / 2 : position;
  const frame =
    calm || lift === 0
      ? rest
      : { ...rest, top: rest.top + lift, bottom: rest.bottom + lift };
  return screenStage(frame, scrollY, layout.width, height);
}

/** Every stage the field needs at a scroll position. */
export function stagesAt(
  layout: Pick<PageLayout, "stages" | "frames" | "width">,
  scroll: StageScroll,
): Stages {
  const work = workStage(layout, scroll);
  return work === undefined ? layout.stages : { ...layout.stages, work };
}

/** The page's layout for the field without its text, which costs most. */
function measureBoxes(
  root: ParentNode,
  view: LayoutView,
): Omit<PageLayout, "lines"> {
  const width = view.document.documentElement.clientWidth;
  const stages: Stages = {};
  const dot = measureDot(root, view, width);
  if (dot !== undefined) stages.hero = dot;
  return { stages, frames: measureFrames(root, view), width };
}

/** Everything the field needs to know about the page's layout. */
export function measureLayout(root: ParentNode, view: LayoutView): PageLayout {
  const layout: PageLayout = {
    ...measureBoxes(root, view),
    lines: measureLines(view),
  };
  const page = view.document.body.getBoundingClientRect();
  if (page.height > 0) layout.end = page.bottom + view.scrollY;
  return layout;
}

/**
 * The stages at the page's scroll position now, with the study row the
 * story picks there, for the field's first frame before the scroll library
 * loads (story-driver.tsx).
 */
export function measureStages(
  root: ParentNode,
  view: LayoutView,
  calm = false,
): Stages {
  const position = view.scrollY;
  const height = view.innerHeight;
  const steps = readStoryElements(root).steps.map((step) =>
    middleSpan(step, position, height),
  );
  return stagesAt(measureBoxes(root, view), {
    position,
    height,
    row: rowInView(position, steps),
    calm,
  });
}

/** Whether two measures give the field the same stages. */
export function sameStages(a: Stages | null, b: Stages): boolean {
  if (a === null) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<
    keyof Stages
  >;
  for (const key of keys) {
    const left = a[key];
    const right = b[key];
    if (left === undefined || right === undefined) {
      if (left !== right) return false;
      continue;
    }
    if (
      left.leaving !== right.leaving ||
      Math.abs(left.x - right.x) > 1e-4 ||
      Math.abs(left.y - right.y) > 1e-4 ||
      Math.abs(left.halfWidth - right.halfWidth) > 1e-4 ||
      Math.abs(left.halfHeight - right.halfHeight) > 1e-4
    ) {
      return false;
    }
  }
  return true;
}
