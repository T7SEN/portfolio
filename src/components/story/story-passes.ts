import { PASSES, type PassId } from "@/engine/story";
import type { PassCard, Point, Stage } from "@/engine/types";

import { FACE_CORNERS, type FaceCorner } from "./pass-face";
import { hasArea, pageRect, type LayoutView } from "./story-stage";
import type { ClearRect, PageRect } from "./story-veil";

// The making-of pass viewer as the field needs it (REQ-ENG-09). One frame,
// marked data-pass-stage, is where the field forms the T7 mark (the
// making-of stage). It is cut into five strips, and a strip whose pass the
// field draws live has its face marked data-live: a window with no fill
// (pass-face.ts), inside whose four corners the field draws the pass of what
// lies behind it. The other strips show a picture.

/** The viewer and its frame, in page coordinates, from the layout. */
export type PassLayout = {
  /** The whole viewer's box; null when the page has none. */
  viewer: PageRect | null;
  /**
   * The frame's box with its corner radius, while any strip of it is live:
   * the plates keep clear of it, however its strips stand in it.
   */
  faces: ClearRect[];
};

/**
 * How far past the screen's top and bottom the viewer still counts as near,
 * in screen heights: near enough that its frame is measured on every scroll
 * frame, so the first that has it whole on the screen is seen.
 */
export const PASS_REACH = 0.5;

const PASS_IDS: ReadonlySet<string> = new Set<string>(PASSES);

function isPassId(value: string | undefined): value is PassId {
  return value !== undefined && PASS_IDS.has(value);
}

/**
 * The marks to read for a strip's corners in the order the engine takes them:
 * top left, top right, bottom right, bottom left of the face. The marks are
 * named by reading direction, so on a right to left page the face's left
 * corners are its end corners.
 */
export function cornerOrder(isRtl: boolean): readonly FaceCorner[] {
  const [topStart, topEnd, bottomEnd, bottomStart] = FACE_CORNERS;
  return isRtl ? [topEnd, topStart, bottomStart, bottomEnd] : FACE_CORNERS;
}

/**
 * A point on the screen, in CSS pixels from its top left corner, in
 * normalised device coordinates: -1 to 1 on both axes, y up.
 */
export function screenPoint(
  x: number,
  y: number,
  width: number,
  height: number,
): Point {
  return { x: (2 * x) / width - 1, y: 1 - (2 * y) / height };
}

const STAGE_SELECTOR = "[data-pass-stage]";

function liveFaces(root: ParentNode): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>("[data-pass-face][data-live]")];
}

/** The viewer's box and the frame's, read with the rest of the layout. */
export function measurePassLayout(
  root: ParentNode,
  view: LayoutView,
): PassLayout {
  const element = root.querySelector("[data-pass-viewer]");
  const box = element === null ? null : pageRect(element, view);
  const frame =
    liveFaces(root).length > 0 ? root.querySelector(STAGE_SELECTOR) : null;
  const frameBox = frame === null ? null : pageRect(frame, view);
  const faces: ClearRect[] = [];
  if (frame !== null && frameBox !== null && hasArea(frameBox)) {
    const radius = Number.parseFloat(
      view.getComputedStyle(frame).borderTopLeftRadius,
    );
    faces.push({ ...frameBox, radius: Number.isFinite(radius) ? radius : 0 });
  }
  return { viewer: box !== null && hasArea(box) ? box : null, faces };
}

/**
 * The radius of a face's corners inside its border, in CSS pixels: where the
 * marks sit and the face clips its contents. The face's corners share one
 * radius; 0 when it has none or it cannot be read.
 */
export function innerRadius(
  style: Pick<CSSStyleDeclaration, "borderTopLeftRadius" | "borderTopWidth">,
): number {
  const radius = Number.parseFloat(style.borderTopLeftRadius);
  const border = Number.parseFloat(style.borderTopWidth);
  const inner =
    (Number.isFinite(radius) ? radius : 0) -
    (Number.isFinite(border) ? border : 0);
  return Math.max(inner, 0);
}

/**
 * Every live strip as the screen shows it now: its pass, the four corners of
 * its face, read from the marks in them, the face's own size inside its
 * border, and its corner radius there. Read on every scroll frame while the
 * field holds the mark, and on every frame while a strip opens or closes. A
 * strip whose pass or corners cannot be read is left out, and a screen with no
 * size gives none.
 */
export function measurePassCards(
  root: ParentNode,
  view: Pick<LayoutView, "innerHeight" | "getComputedStyle"> & {
    document: Pick<Document, "documentElement">;
  },
): PassCard[] {
  const width = view.document.documentElement.clientWidth;
  const height = view.innerHeight;
  if (!(width > 0) || !(height > 0)) return [];
  return liveFaces(root).flatMap((face) => {
    const pass = face.dataset.passFace;
    if (!isPassId(pass)) return [];
    const style = view.getComputedStyle(face);
    const isRtl = style.direction === "rtl";
    const [a, b, c, d] = cornerOrder(isRtl).map((corner) => {
      const mark = face.querySelector(`[data-corner="${corner}"]`);
      if (mark === null) return null;
      const rect = mark.getBoundingClientRect();
      return screenPoint(
        (rect.left + rect.right) / 2,
        (rect.top + rect.bottom) / 2,
        width,
        height,
      );
    });
    if (!a || !b || !c || !d) return [];
    // The marks sit in the corners of the face's box inside its border.
    const own = { width: face.clientWidth, height: face.clientHeight };
    const radius = innerRadius(style);
    return [
      {
        pass,
        corners: [a, b, c, d] as const,
        ...(own.width > 0 && own.height > 0 ? { size: own } : {}),
        ...(radius > 0 ? { radius } : {}),
      },
    ];
  });
}

/**
 * How much of the frame's height has to be on the screen for the field to
 * form the mark in it. Not all of it: a link to the chapter lands with its
 * heading at the screen's top, which leaves the frame's foot under a laptop's
 * screen, by up to an eighth of it on the sizes measured (D-259). It also
 * starts the mark before the frame has all arrived.
 */
export const FRAME_SHARE = 0.75;

/**
 * The making-of stage: the frame as the screen shows it now, in normalised
 * device coordinates. The field forms the T7 mark inside it only while
 * FRAME_SHARE of the frame is on the screen: before it arrives and once it
 * has scrolled away the field is the flow, so no particle waits in a frame
 * out of sight, and the flow gathers into it as it comes back.
 * Undefined when the page has no frame, when less of it is on the screen,
 * or when the screen has no size. leaving gives the frame's place wherever it
 * is, for the strips on their way in and out and for the moment the mark is
 * still held after that (mark-hold.ts).
 */
export function measureFrameStage(
  root: ParentNode,
  view: Pick<LayoutView, "innerHeight"> & {
    document: Pick<Document, "documentElement">;
  },
  leaving = false,
): Stage | undefined {
  const width = view.document.documentElement.clientWidth;
  const height = view.innerHeight;
  if (!(width > 0) || !(height > 0)) return undefined;
  const frame = root.querySelector(STAGE_SELECTOR);
  if (frame === null) return undefined;
  const box = frame.getBoundingClientRect();
  if (!(box.width > 0) || !(box.height > 0)) return undefined;
  const shown = Math.min(box.bottom, height) - Math.max(box.top, 0);
  if (!leaving && shown < box.height * FRAME_SHARE) return undefined;
  const centre = screenPoint(
    (box.left + box.right) / 2,
    (box.top + box.bottom) / 2,
    width,
    height,
  );
  return {
    x: centre.x,
    y: centre.y,
    halfWidth: box.width / width,
    halfHeight: box.height / height,
  };
}

/** Whether the viewer is on the screen or within PASS_REACH of it. */
export function isViewerNear(
  viewer: PageRect | null | undefined,
  position: number,
  height: number,
): boolean {
  if (viewer === null || viewer === undefined || !(height > 0)) return false;
  const reach = height * PASS_REACH;
  return (
    viewer.top < position + height + reach && viewer.bottom > position - reach
  );
}

// Smaller moves than this are the same place: a ten-thousandth of the half
// screen is far under a pixel.
const CORNER_EPSILON = 1e-4;

/** Whether two sets of strips give the field the same windows. */
export function samePasses(
  a: readonly PassCard[] | null,
  b: readonly PassCard[] | null,
): boolean {
  if (a === null || b === null) return a === b;
  if (a.length !== b.length) return false;
  return a.every((card, index) => {
    const other = b[index];
    if (other === undefined || other.pass !== card.pass) return false;
    return card.corners.every((corner, place) => {
      const match = other.corners[place];
      return (
        match !== undefined &&
        Math.abs(corner.x - match.x) <= CORNER_EPSILON &&
        Math.abs(corner.y - match.y) <= CORNER_EPSILON
      );
    });
  });
}
