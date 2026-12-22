import type { CarryTitle } from "../types";
import { TITLE_STEP_PX, alphaPoints, boxOf, fitLine } from "./carry";

// The largest line box drawn, in CSS pixels: a title line is far smaller,
// and a box past this is a mistake on the page, not worth a huge canvas.
const MAX_LINE_WIDTH = 4096;
const MAX_LINE_HEIGHT = 1024;

/**
 * A re-form's title as points (carry.ts): each line drawn with the page's
 * font on a 2D canvas, fitted to its box, and its letter pixels taken every
 * TITLE_STEP_PX, as x, y pairs in the screen's CSS pixels. The page's own
 * fonts are the document's, so the letters match the title the page sets;
 * a font still loading draws in its fallback, as the page shows it then.
 * No canvas, one the browser will not let be read (some privacy add-ons), or
 * a line with no box gives no points: the particles drift instead, since a
 * throw here would cost the visitor the whole tier for one move.
 */
export function sampleTitle(
  doc: Document,
  title: CarryTitle,
  cssWidth: number,
  cssHeight: number,
): number[] {
  try {
    return drawTitle(doc, title, cssWidth, cssHeight);
  } catch {
    return [];
  }
}

function drawTitle(
  doc: Document,
  title: CarryTitle,
  cssWidth: number,
  cssHeight: number,
): number[] {
  if (title.lines.length === 0) return [];
  const canvas = doc.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (context === null) return [];

  const points: number[] = [];
  for (const line of title.lines) {
    const box = boxOf(line.stage, cssWidth, cssHeight);
    const width = Math.ceil(box.width);
    const height = Math.ceil(box.height);
    if (
      width < 1 ||
      height < 1 ||
      width > MAX_LINE_WIDTH ||
      height > MAX_LINE_HEIGHT
    ) {
      continue;
    }
    // A new size clears the canvas and resets its state, the font too.
    canvas.width = width;
    canvas.height = height;
    context.font = title.font;
    context.textBaseline = "alphabetic";
    context.fillStyle = "#fff";
    const metrics = context.measureText(line.text);
    const ascent =
      metrics.fontBoundingBoxAscent || metrics.actualBoundingBoxAscent;
    const descent =
      metrics.fontBoundingBoxDescent || metrics.actualBoundingBoxDescent;
    const fit = fitLine({ advance: metrics.width, ascent, descent }, box);
    context.setTransform(fit.scale, 0, 0, fit.scale, fit.x, fit.baseline);
    context.fillText(line.text, 0, 0);
    const pixels = context.getImageData(0, 0, width, height).data;
    const found = alphaPoints(
      pixels,
      width,
      height,
      TITLE_STEP_PX,
      box.left,
      box.top,
    );
    for (const value of found) points.push(value);
  }
  return points;
}
