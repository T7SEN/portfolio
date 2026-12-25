import { SLIDE_MOVED } from "@/components/home/pass-slide";
import { overlayStore, type OverlayStore } from "@/lib/overlay-store";

import {
  canScroll,
  currentParts,
  fillsScreen,
  markY,
  RAIL_EDGE_PX,
  RAIL_SHOWN_MS,
  readingLine,
  scrollForThumb,
  spreadLabels,
  thumbHeight,
  thumbTop,
  toneAt,
  type RailPage,
  type RailSpan,
  type RailToneSpan,
} from "./scroll-rail-math";
import {
  RAIL_HOLD_ATTRIBUTE,
  RAIL_LIGHT_ATTRIBUTE,
  RAIL_PART_ATTRIBUTE,
  RAIL_TONE_ATTRIBUTE,
} from "./scroll-rail-marks";
import { scrollToSection } from "./scroll-to-section";

export type ScrollRail = {
  /** Reads the page's parts and sizes again: a new page, a new size. */
  measure(): void;
  /** Removes the rail and every listener (REQ-SCR-04). */
  stop(): void;
};

export type ScrollRailOptions = {
  doc?: Document;
  overlay?: Pick<OverlayStore, "getSnapshot" | "subscribe">;
  /** Takes the page to a part by its id; the palette's own scroll. */
  goTo?: (id: string) => boolean;
};

type Part = { id: string; name: string; top: number };

// The making-of's slide while it holds its row, and its five ticks, whose
// data-middle names the card in the middle (pass-viewer.tsx).
const SLIDE_SELECTOR = '[data-part="pass-stretch"]';
const TICKS_SELECTOR = '[data-part="pass-rail"]';
const CARDS = 5;

// A stretch's place in the page from its layout, never its transform: a
// block waiting to rise sits 18 px low until it reveals (page-reveals), and
// the rail would keep that offset, since a transform resizes nothing.
function span(element: Element): RailSpan {
  let top = 0;
  for (
    let node: Element | null = element;
    node instanceof HTMLElement;
    node = node.offsetParent
  ) {
    top += node.offsetTop;
  }
  const height = element instanceof HTMLElement ? element.offsetHeight : 0;
  return { top, bottom: top + height };
}

function isShown(element: Element): boolean {
  return element.getClientRects().length > 0;
}

function piece(doc: Document, name: string, tag = "div"): HTMLElement {
  const element = doc.createElement(tag);
  element.setAttribute("data-rail-piece", name);
  return element;
}

/**
 * Draws the scroll rail and keeps it with the page (D-228, REQ-MOT-08): a
 * column of faint dots at the screen's inline end with a lit stretch of
 * them for the thumb, dim at rest and full while the page moves, while the
 * pointer is near and while it is dragged. Pressing the track or dragging
 * the thumb scrolls the page natively, which also ends a wheel glide
 * (smooth-scroll-session.ts). Each named part of the page has a mark, the
 * part the visitor is in lit, and its name shows with the pointer near; a
 * name goes to its part. The rail takes the field's glow over the field,
 * the paper colour on reading parts and turns dark with a glow ring over a
 * light picture; it gives way to five squares while the making-of holds
 * its row, and hides where a held screen fills the screen, while the menu
 * or the palette is open and when the page fits the screen. The loader
 * and a page move hide it in CSS (globals.css), and calm keeps its fades
 * alone. Decorative to assistive technology: the page scrolls and its
 * parts are reached as they always were (aria-hidden).
 */
export function startScrollRail({
  doc = document,
  overlay = overlayStore,
  goTo = scrollToSection,
}: ScrollRailOptions = {}): ScrollRail {
  const found = doc.defaultView;
  if (found === null) {
    return { measure: () => undefined, stop: () => undefined };
  }
  const view: Window = found;

  const rail = piece(doc, "rail");
  rail.removeAttribute("data-rail-piece");
  rail.setAttribute("data-part", "scroll-rail");
  rail.setAttribute("aria-hidden", "true");
  const track = piece(doc, "track");
  const marks = piece(doc, "marks");
  const thumb = piece(doc, "thumb");
  const cards = piece(doc, "cards");
  const squares = Array.from({ length: CARDS }, () => {
    const square = piece(doc, "card", "span");
    cards.append(square);
    return square;
  });
  rail.append(track, marks, thumb, cards);
  doc.body.append(rail);

  let parts: Part[] = [];
  let ticks: HTMLElement[] = [];
  let labels: HTMLElement[] = [];
  let tones: RailToneSpan[] = [];
  let lights: RailSpan[] = [];
  let holds: RailSpan[] = [];
  let slide: RailSpan | null = null;
  let trackHeight = 0;
  // The bar lies above the track, so a pointer over it leaves the rail be.
  let trackTop = 0;
  let thumbSize = 0;
  let thumbAt = 0;

  let frame = 0;
  let shownTimer = 0;
  let isDragging = false;
  let isNear = false;
  let isRtl = false;
  let grab = 0;

  const flag = (name: string, on: boolean) => {
    if (rail.hasAttribute(name) !== on) rail.toggleAttribute(name, on);
  };

  function page(): RailPage {
    const root = doc.documentElement;
    return {
      scrollY: view.scrollY,
      viewHeight: root.clientHeight,
      pageHeight: root.scrollHeight,
      trackHeight,
    };
  }

  function measure() {
    trackHeight = track.clientHeight;
    trackTop = track.getBoundingClientRect().top;
    // Read here, not on every pointer move: the page's direction changes
    // only with the page.
    isRtl = view.getComputedStyle(doc.documentElement).direction === "rtl";
    parts = [...doc.querySelectorAll<HTMLElement>(`[${RAIL_PART_ATTRIBUTE}]`)]
      .filter(isShown)
      .map((element) => ({
        id: element.id,
        name: element.getAttribute(RAIL_PART_ATTRIBUTE) ?? "",
        top: span(element).top,
      }))
      .filter((part) => part.id !== "" && part.name !== "")
      .sort((a, b) => a.top - b.top);
    tones = [...doc.querySelectorAll(`[${RAIL_TONE_ATTRIBUTE}]`)]
      .filter(isShown)
      .map((element) => ({
        ...span(element),
        tone:
          element.getAttribute(RAIL_TONE_ATTRIBUTE) === "field"
            ? ("field" as const)
            : ("read" as const),
      }));
    lights = [...doc.querySelectorAll(`[${RAIL_LIGHT_ATTRIBUTE}]`)]
      .filter(isShown)
      .map((element) => span(element));
    holds = [...doc.querySelectorAll(`[${RAIL_HOLD_ATTRIBUTE}]`)]
      .filter(isShown)
      .map((element) => span(element));
    const stretch = doc.querySelector(SLIDE_SELECTOR);
    slide = stretch !== null && isShown(stretch) ? span(stretch) : null;
    drawMarks();
    update();
  }

  function drawMarks() {
    const now = page();
    thumbSize = thumbHeight(now);
    const ys = parts.map((part) => markY(part.top, now, thumbSize));
    const spread = spreadLabels(ys, trackHeight);
    marks.replaceChildren();
    ticks = [];
    labels = [];
    parts.forEach((part, index) => {
      const tick = piece(doc, "mark", "span");
      tick.style.transform = `translateY(${ys[index] ?? 0}px)`;
      const label = piece(doc, "label", "span");
      label.textContent = part.name;
      label.style.top = `${spread[index] ?? 0}px`;
      label.addEventListener("click", () => {
        goTo(part.id);
      });
      ticks.push(tick);
      labels.push(label);
      marks.append(tick, label);
    });
  }

  function update() {
    frame = 0;
    const now = page();
    const isEmpty = !canScroll(now);
    flag("data-empty", isEmpty);
    if (isEmpty) {
      setHover();
      return;
    }

    thumbSize = thumbHeight(now);
    thumbAt = thumbTop(now, thumbSize);
    thumb.style.height = `${thumbSize}px`;
    thumb.style.transform = `translateY(${thumbAt}px)`;

    const lit = new Set(
      currentParts(
        parts.map((part) => part.top),
        readingLine(now),
      ),
    );
    ticks.forEach((tick, index) =>
      tick.toggleAttribute("data-on", lit.has(index)),
    );
    labels.forEach((label, index) =>
      label.toggleAttribute("data-on", lit.has(index)),
    );

    const middle = now.scrollY + now.viewHeight / 2;
    const tone = toneAt(middle, tones, lights);
    if (rail.getAttribute("data-tone") !== tone) {
      rail.setAttribute("data-tone", tone);
    }

    const inSlide =
      slide !== null && fillsScreen([slide], now.scrollY, now.viewHeight);
    flag("data-cards", inSlide);
    if (inSlide) {
      cards.style.transform = `translateY(${thumbAt + thumbSize / 2}px) translateY(-50%)`;
      const card = Number(
        doc.querySelector(TICKS_SELECTOR)?.getAttribute("data-middle"),
      );
      squares.forEach((square, index) =>
        square.toggleAttribute("data-on", index === card),
      );
    }

    flag(
      "data-held",
      !isDragging && fillsScreen(holds, now.scrollY, now.viewHeight),
    );
    setHover();
  }

  const schedule = () => {
    if (frame === 0) frame = view.requestAnimationFrame(update);
  };

  function show() {
    flag("data-shown", true);
    view.clearTimeout(shownTimer);
    shownTimer = view.setTimeout(() => {
      if (!isDragging) flag("data-shown", false);
    }, RAIL_SHOWN_MS);
  }

  // Never on a hidden rail: its names take the pointer while it is on, so
  // a press beside a held screen would land on a name nobody can see.
  function setHover() {
    const isHidden =
      rail.hasAttribute("data-held") ||
      rail.hasAttribute("data-off") ||
      rail.hasAttribute("data-empty");
    flag("data-hover", isDragging || (isNear && !isHidden));
  }

  const onScroll = () => {
    schedule();
    show();
  };

  const isEnd = (x: number) =>
    isRtl
      ? x < RAIL_EDGE_PX
      : x > doc.documentElement.clientWidth - RAIL_EDGE_PX;

  const onPointerMove = (event: PointerEvent) => {
    if (isDragging) {
      drag(event);
      return;
    }
    const over = event.target instanceof Node && rail.contains(event.target);
    const near = over || (isEnd(event.clientX) && event.clientY >= trackTop);
    if (near === isNear) return;
    isNear = near;
    setHover();
    if (near) show();
  };

  const onLeave = () => {
    if (isDragging || !isNear) return;
    isNear = false;
    setHover();
  };

  function drag(event: PointerEvent) {
    const box = track.getBoundingClientRect();
    const top = event.clientY - box.top - grab;
    view.scrollTo({
      top: scrollForThumb(top, page(), thumbSize),
      behavior: "instant",
    });
    show();
  }

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    if (
      event.target instanceof Element &&
      event.target.closest('[data-rail-piece="label"]')
    )
      return;
    if (rail.hasAttribute("data-empty")) return;
    event.preventDefault();
    const local = event.clientY - track.getBoundingClientRect().top;
    const onThumb = local >= thumbAt && local <= thumbAt + thumbSize;
    grab = onThumb ? local - thumbAt : thumbSize / 2;
    isDragging = true;
    rail.setPointerCapture(event.pointerId);
    flag("data-drag", true);
    setHover();
    drag(event);
    schedule();
  };

  const release = () => {
    if (!isDragging) return;
    isDragging = false;
    flag("data-drag", false);
    setHover();
    show();
    schedule();
  };

  const onOverlay = () => {
    const isOpen = overlay.getSnapshot() !== null;
    flag("data-off", isOpen);
    if (isOpen) {
      release();
      isNear = false;
    }
    setHover();
  };

  let resize: ResizeObserver | null = null;
  let unsubscribeOverlay: (() => void) | null = null;

  function stop() {
    resize?.disconnect();
    view.removeEventListener("scroll", onScroll);
    view.removeEventListener("resize", measure);
    view.removeEventListener(SLIDE_MOVED, schedule);
    view.removeEventListener("pointermove", onPointerMove);
    doc.documentElement.removeEventListener("pointerleave", onLeave);
    unsubscribeOverlay?.();
    if (frame !== 0) view.cancelAnimationFrame(frame);
    view.clearTimeout(shownTimer);
    rail.remove();
  }

  // A failure part way takes the rail away again before it is passed on,
  // so the native bar the island gives back stands alone.
  try {
    begin();
  } catch (error) {
    stop();
    throw error;
  }
  return { measure, stop };

  function begin() {
    resize = new ResizeObserver(() => measure());
    resize.observe(doc.body);
    view.addEventListener("scroll", onScroll, { passive: true });
    view.addEventListener("resize", measure);
    view.addEventListener(SLIDE_MOVED, schedule);
    view.addEventListener("pointermove", onPointerMove, { passive: true });
    doc.documentElement.addEventListener("pointerleave", onLeave);
    rail.addEventListener("pointerdown", onPointerDown);
    rail.addEventListener("pointerup", release);
    rail.addEventListener("pointercancel", release);
    rail.addEventListener("lostpointercapture", release);
    unsubscribeOverlay = overlay.subscribe(onOverlay);
    onOverlay();
    void doc.fonts?.ready.then(() => {
      if (rail.isConnected) measure();
    });
    measure();
  }
}
