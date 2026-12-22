import type { CarryTitle, Stage } from "@/engine/types";
import type { CarryTarget } from "@/lib/carry";

// Loaded by dynamic import (carry-reform.ts loadMeasure), only once a live
// field has drawn, so it never enters a page's first load.

/**
 * The least of the picture, in CSS px, that must be on the first screen for
 * the field to form it (the mockup of 21 Nov 2026). On a phone it is below
 * the first screen, so the field forms the title alone.
 */
export const PICTURE_MIN_PX = 96;

/** What the measure reads from the window; a fake in unit tests. */
export type MeasureView = Pick<Window, "innerHeight" | "getComputedStyle"> & {
  document: Pick<
    Document,
    "documentElement" | "createRange" | "createTreeWalker"
  >;
};

type Box = { top: number; bottom: number; left: number; right: number };

/**
 * A box as the screen shows it, as a stage: its centre and its halves in
 * normalised device coordinates, the screen being -1 to 1 on both axes, y
 * up, as setStage takes them.
 */
export function toStage(box: Box, width: number, height: number): Stage {
  return {
    x: (box.left + box.right) / width - 1,
    y: 1 - (box.top + box.bottom) / height,
    halfWidth: (box.right - box.left) / width,
    halfHeight: (box.bottom - box.top) / height,
  };
}

function screenOf(view: MeasureView) {
  return {
    width: view.document.documentElement.clientWidth,
    height: view.innerHeight,
  };
}

type Line = Box & { text: string };

// Each character's box, read with a Range, sorts it into its line: a box
// whose middle is below the line's bottom starts the next one. Each line's
// box is the union of its letters, not the heading's block, so the engine
// draws the words where the page sets them.
function readLines(element: Element, view: MeasureView): Line[] {
  const doc = view.document;
  const range = doc.createRange();
  const walker = doc.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const lines: Line[] = [];
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const text = node.textContent ?? "";
    for (let index = 0; index < text.length; index += 1) {
      const char = text.charAt(index);
      const line = lines.at(-1);
      if (char.trim() === "") {
        if (line !== undefined) line.text += " ";
        continue;
      }
      range.setStart(node, index);
      range.setEnd(node, index + 1);
      const rect = range.getClientRects()[0];
      if (rect === undefined || rect.width <= 0 || rect.height <= 0) continue;
      if (line === undefined || (rect.top + rect.bottom) / 2 > line.bottom) {
        lines.push({
          text: char,
          top: rect.top,
          bottom: rect.bottom,
          left: rect.left,
          right: rect.right,
        });
        continue;
      }
      line.text += char;
      line.top = Math.min(line.top, rect.top);
      line.bottom = Math.max(line.bottom, rect.bottom);
      line.left = Math.min(line.left, rect.left);
      line.right = Math.max(line.right, rect.right);
    }
  }
  return lines;
}

function transform(text: string, textTransform: string): string {
  if (textTransform === "uppercase") return text.toUpperCase();
  if (textTransform === "lowercase") return text.toLowerCase();
  return text;
}

/**
 * The title's lines on the first screen as the engine draws them: each
 * line's words and box, and the font as the canvas takes it, read from the
 * page (the computed font shorthand can be empty). Null when no line shows.
 */
export function measureTitle(
  element: Element,
  view: MeasureView,
): CarryTitle | null {
  const { width, height } = screenOf(view);
  if (!(width > 0) || !(height > 0)) return null;
  const style = view.getComputedStyle(element);
  const lines = readLines(element, view)
    .filter((line) => line.bottom > 0 && line.top < height)
    .map((line) => ({
      text: transform(
        line.text.replace(/\s+/g, " ").trim(),
        style.textTransform,
      ),
      stage: toStage(line, width, height),
    }));
  if (lines.length === 0) return null;
  return {
    lines,
    font: `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`,
  };
}

/**
 * The picture's whole box when at least PICTURE_MIN_PX of it is on the
 * first screen, else null; the engine cuts the box to the screen itself.
 */
export function measurePicture(
  element: Element,
  view: MeasureView,
): Stage | null {
  const { width, height } = screenOf(view);
  if (!(width > 0) || !(height > 0)) return null;
  const rect = element.getBoundingClientRect();
  const shown = Math.min(rect.bottom, height) - Math.max(rect.top, 0);
  if (!(rect.width > 0) || shown < PICTURE_MIN_PX) return null;
  return toStage(rect, width, height);
}

/**
 * Where a re-form lands: the title's lines, and the picture where enough of
 * it shows. Null when no line of the title is on the first screen.
 */
export function measureTarget(
  title: Element,
  picture: Element | null,
  view: MeasureView,
): CarryTarget | null {
  const lines = measureTitle(title, view);
  if (lines === null) return null;
  return {
    title: lines,
    picture: picture === null ? null : measurePicture(picture, view),
  };
}
