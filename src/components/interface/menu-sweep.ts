import { colors } from "@/tokens/colors";

import {
  cssEase,
  cubicBezier,
  closeFront,
  coverAt,
  dotColour,
  dotFill,
  EASE_OUT_EXPO,
  EASE_SLIDE,
  farCorner,
  hexRgb,
  ICON_MORPH_MS,
  iconPath,
  openFront,
  PART,
  type Point,
  SWEEP_CELL,
  SWEEP_CLOSE_EASE,
  SWEEP_CLOSE_LEAD_MS,
  SWEEP_CLOSE_MS,
  SWEEP_DOT_MAX,
  SWEEP_MAX_STEP_MS,
  SWEEP_OPEN_EASE,
  SWEEP_OPEN_MS,
  sweepReach,
  type Bezier,
} from "./menu-sweep-math";

/**
 * The menu's halftone open and close on the page (REQ-MOT-07, D-227), with
 * no React: menu-dialog.tsx starts one when its content mounts and one when
 * it closes. The dots are drawn on the menu's own canvas, under its parts,
 * while the menu's black is off (data-sweep); each part comes in once the
 * dots behind it are whole, and on close goes before them. Nothing here runs
 * in calm mode or under reduced motion: the dialog fades instead.
 */

export type SweepHandle = { cancel(): void };

const NONE: SweepHandle = { cancel() {} };

const STANDARD = "cubic-bezier(0.4, 0, 0.2, 1)";

/** The attribute that turns the menu's black off while the dots draw it. */
export const SWEEP_ATTRIBUTE = "data-sweep";

/**
 * Set on the html element while a menu that opened with the halftone is
 * mounted: the menu's bar holds the page bar's place on top of the dots
 * from the open's first frame to the close's last, so the page's own bar,
 * the same controls in the same place, hides under it (globals.css)
 * [T7SEN, 22 Nov 2026].
 */
export const MENU_COVER_ATTRIBUTE = "data-menu-cover";

/**
 * Set on the html element for MENU_STILL_MS once such a menu unmounts: the
 * page's bar, back in place, takes the pointer's hover at once instead of
 * rising 2 px into it after the menu has gone (globals.css). Measured in
 * Comet, 22 Nov 2026: without it Menu rose over 0.3 s.
 */
export const MENU_STILL_ATTRIBUTE = "data-menu-still";
export const MENU_STILL_MS = 300;

/**
 * The quiet pill's raised look held while Menu and Close hand over (the
 * class is in MENU_CONTROL): on Close when Menu was raised, by hover or
 * keyboard focus, as it opened the menu, until the pointer leaves Close;
 * and on Menu for MENU_STILL_MS when a raised Close goes. The browser gives
 * a new element its hover a frame or two late, and Radix gives focus back
 * after the unmount, so without it the circle sat 2 px low for a frame
 * (measured in Comet, 22 Nov 2026).
 */
export const HOVER_HELD_ATTRIBUTE = "data-hover-held";

type Parts = {
  /**
   * The parts that come in behind the dots and go before them, in order:
   * the label, the rows, the links, the preview. The bar is never among
   * them: it stays on top throughout, Close where Menu was.
   */
  parts: HTMLElement[];
  topRule: HTMLElement | null;
};

function partsOf(content: HTMLElement): Parts {
  return {
    parts: [
      ...content.querySelectorAll<HTMLElement>(
        '[data-sweep-part="part"], [data-sweep-part="row"]',
      ),
    ],
    topRule: content.querySelector<HTMLElement>('[data-part="menu-rule-top"]'),
  };
}

/**
 * Where the dots start and end: the Close control's middle, where Menu
 * was, and its rim, half its width, from which they grow and to which they
 * shrink back while the control stays on top.
 */
function geometry(content: HTMLElement) {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const control = content.querySelector('[data-part="menu-close"]');
  const box = control?.getBoundingClientRect() ?? null;
  const origin: Point =
    box === null
      ? { x: width - 40, y: 40 }
      : { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  const rim = box === null ? 0 : Math.min(box.width, box.height) / 2;
  return {
    width,
    height,
    control,
    origin,
    rim,
    reach: sweepReach(origin, width, height),
  };
}

/** Whether this browser can play the sweep: the Web Animations API and frames. */
export function canSweep(content: HTMLElement | null): content is HTMLElement {
  return (
    content !== null &&
    typeof content.animate === "function" &&
    typeof requestAnimationFrame === "function" &&
    typeof Path2D === "function"
  );
}

type Painter = (front: number) => void;

const BUCKETS = 14;

function painter(
  canvas: HTMLCanvasElement,
  origin: Point,
  width: number,
  height: number,
): Painter | null {
  const context = canvas.getContext("2d");
  if (context === null) return null;
  // The screen's own density, so a dot's edge is as sharp as the page's
  // type on a 3x phone; no further, which would only cost memory.
  const ratio = Math.min(3, window.devicePixelRatio || 1);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);

  const glow = hexRgb(colors.glow);
  const black = hexRgb(colors.void);
  const solidFill = `rgb(${black.join(" ")})`;
  const fills = Array.from(
    { length: BUCKETS },
    (_, bucket) =>
      `rgb(${dotColour((bucket + 0.5) / BUCKETS, glow, black).join(" ")})`,
  );
  // Every cell's centre and its distance from the origin, once.
  const cells: number[] = [];
  const half = SWEEP_CELL / 2;
  for (let y = half; y < height + SWEEP_CELL; y += SWEEP_CELL) {
    for (let x = half; x < width + SWEEP_CELL; x += SWEEP_CELL) {
      cells.push(x, y, Math.hypot(x - origin.x, y - origin.y));
    }
  }

  return (front) => {
    context.clearRect(0, 0, width, height);
    const solid = new Path2D();
    const dots = Array.from({ length: BUCKETS }, () => new Path2D());
    for (let i = 0; i < cells.length; i += 3) {
      const fill = dotFill(front, cells[i + 2]!);
      if (fill <= 0) continue;
      const x = cells[i]!;
      const y = cells[i + 1]!;
      if (fill >= 1) {
        solid.rect(
          x - half - 0.5,
          y - half - 0.5,
          SWEEP_CELL + 1,
          SWEEP_CELL + 1,
        );
        continue;
      }
      const radius = Math.max(0.6, fill * SWEEP_DOT_MAX);
      const path = dots[Math.min(BUCKETS - 1, Math.floor(fill * BUCKETS))]!;
      path.moveTo(x + radius, y);
      path.arc(x, y, radius, 0, Math.PI * 2);
    }
    context.fillStyle = solidFill;
    context.fill(solid);
    dots.forEach((path, bucket) => {
      context.fillStyle = fills[bucket]!;
      context.fill(path);
    });
  };
}

/** One sweep's animations, frames and timers, so cancel ends them all. */
function tracker(content: HTMLElement) {
  const animations: Animation[] = [];
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const frames = new Set<number>();
  return {
    play(
      element: Element,
      keyframes: Keyframe[],
      options: KeyframeAnimationOptions,
    ) {
      const animation = element.animate(keyframes, options);
      animations.push(animation);
      return animation;
    },
    /** Every animation played so far. */
    held() {
      return [...animations];
    },
    after(ms: number, run: () => void) {
      const timer = setTimeout(() => {
        timers.delete(timer);
        run();
      }, ms);
      timers.add(timer);
    },
    /**
     * A clock of drawn frames while the menu is mounted: elapsed ms, from 0
     * on the first frame drawn, moving on at most maxStep from one frame to
     * the next, so a page kept busy slows the motion instead of skipping
     * it. Read with performance.now(), since a frame's own timestamp can
     * date from before the page was blocked. It runs until frame returns
     * false.
     */
    clock(maxStep: number, frame: (elapsed: number) => boolean) {
      if (typeof requestAnimationFrame !== "function") {
        frame(Number.POSITIVE_INFINITY);
        return;
      }
      let elapsed = 0;
      let last: number | null = null;
      const step = () => {
        frames.delete(id);
        if (!content.isConnected) return;
        const now = performance.now();
        elapsed += last === null ? 0 : Math.min(now - last, maxStep);
        last = now;
        if (frame(elapsed)) {
          id = requestAnimationFrame(step);
          frames.add(id);
        }
      };
      let id = requestAnimationFrame(step);
      frames.add(id);
    },
    /** Eased progress over ms, frame by frame, while the menu is mounted. */
    over(
      ms: number,
      ease: Bezier,
      frame: (e: number) => void,
      done?: () => void,
    ) {
      const eased = cubicBezier(ease);
      this.clock(Number.POSITIVE_INFINITY, (elapsed) => {
        const p = Math.min(1, elapsed / ms);
        frame(eased(p));
        if (p < 1) return true;
        done?.();
        return false;
      });
    },
    stop() {
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
      for (const id of frames) cancelAnimationFrame(id);
      frames.clear();
      for (const animation of animations) animation.cancel();
      animations.length = 0;
    },
  };
}

function setSweep(
  elements: (HTMLElement | null)[],
  mode: "open" | "close" | null,
) {
  for (const element of elements) {
    if (mode === null) element?.removeAttribute(SWEEP_ATTRIBUTE);
    else element?.setAttribute(SWEEP_ATTRIBUTE, mode);
  }
}

function iconOf(content: HTMLElement) {
  return content.querySelector<SVGPathElement>(
    '[data-part="menu-close"] svg path',
  );
}

/**
 * The open: the dots grow out of the rim of the Close control, which sits
 * where Menu was; the bar stays on top throughout, Close's lines turning
 * into the cross; the other parts come in behind the dots. onSettled runs
 * once every part is at rest.
 */
export function openSweep(
  content: HTMLElement,
  overlay: HTMLElement | null,
  onSettled: () => void,
): SweepHandle {
  const canvas = content.querySelector<HTMLCanvasElement>(
    'canvas[data-part="menu-sweep"]',
  );
  const { width, height, origin, rim, reach } = geometry(content);
  const paint = canvas === null ? null : painter(canvas, origin, width, height);
  if (canvas === null || paint === null) {
    onSettled();
    return NONE;
  }

  const { parts, topRule } = partsOf(content);
  // Measured before anything moves.
  const timed = [...parts, ...(topRule ? [topRule] : [])].map((element) => ({
    element,
    at: coverAt(farCorner(element.getBoundingClientRect(), origin), reach, rim),
  }));
  const run = tracker(content);
  const rows: HTMLElement[] = [];
  let end = SWEEP_OPEN_MS;

  setSweep([content, overlay], "open");
  canvas.hidden = false;
  paint(openFront(0, reach, rim));

  for (const { element, at } of timed) {
    const kind = element === topRule ? "rule" : element.dataset.sweepPart;
    if (kind === "rule") {
      run.play(element, [{ transform: "scaleX(0)" }, { transform: "none" }], {
        duration: PART.ruleMs,
        delay: at,
        easing: cssEase(EASE_OUT_EXPO),
        fill: "backwards",
      });
      end = Math.max(end, at + PART.ruleMs);
    } else if (kind === "row") {
      // The row's rule draws in, then its title slides up from behind it.
      rows.push(element);
      element.style.overflow = "clip";
      const rule = element.querySelector('[data-part="menu-rule"]');
      const link = element.querySelector("a");
      if (rule !== null) {
        run.play(rule, [{ transform: "scaleX(0)" }, { transform: "none" }], {
          duration: PART.ruleMs,
          delay: at,
          easing: cssEase(EASE_OUT_EXPO),
          fill: "backwards",
        });
      }
      if (link !== null) {
        // Far enough down that the focus ring of a focused row stays
        // clipped with it, not a line under the row.
        run.play(
          link,
          [
            { transform: "translateY(calc(100% + 8px))" },
            { transform: "none" },
          ],
          {
            duration: PART.slideMs,
            delay: at + PART.slideDelayMs,
            easing: cssEase(EASE_SLIDE),
            fill: "backwards",
          },
        );
      }
      end = Math.max(end, at + PART.slideDelayMs + PART.slideMs);
    } else {
      run.play(
        element,
        [
          { opacity: 0, transform: `translateY(${PART.rise}px)` },
          { opacity: 1, transform: "none" },
        ],
        {
          duration: PART.riseMs,
          delay: at,
          easing: cssEase(EASE_OUT_EXPO),
          fill: "backwards",
        },
      );
      end = Math.max(end, at + PART.riseMs);
    }
  }

  const icon = iconOf(content);
  icon?.setAttribute("d", iconPath(0));

  // The front passes the far corner: the menu's black is whole, so it is
  // the menu's own again.
  let isDrawn = false;
  const drawn = () => {
    isDrawn = true;
    setSweep([content, overlay], null);
    canvas.hidden = true;
  };

  let settled = false;
  const settle = () => {
    if (settled) return;
    settled = true;
    run.stop();
    drawn();
    icon?.setAttribute("d", iconPath(1));
    for (const row of rows) row.style.overflow = "";
    onSettled();
  };

  // One clock for the dots, the icon and every part, held at their start
  // until the first frame is drawn and moving on a frame at a time
  // (SWEEP_MAX_STEP_MS), so they keep time with each other and the open is
  // always seen leaving the control, however busy the mount kept the page.
  const held = run.held();
  for (const animation of held) animation.pause();
  const front = cubicBezier(SWEEP_OPEN_EASE);
  const turn = cubicBezier(EASE_OUT_EXPO);
  run.clock(SWEEP_MAX_STEP_MS, (elapsed) => {
    for (const animation of held) animation.currentTime = elapsed;
    icon?.setAttribute(
      "d",
      iconPath(turn(Math.min(1, elapsed / ICON_MORPH_MS))),
    );
    if (!isDrawn) {
      paint(openFront(front(Math.min(1, elapsed / SWEEP_OPEN_MS)), reach, rim));
      if (elapsed >= SWEEP_OPEN_MS) drawn();
    }
    if (elapsed < end) return true;
    settle();
    return false;
  });
  // A hidden tab draws no frames; the menu still settles.
  const limit = setTimeout(settle, end + 2000);

  return {
    cancel() {
      clearTimeout(limit);
      settled = true;
      run.stop();
      drawn();
      icon?.setAttribute("d", iconPath(1));
      for (const row of rows) row.style.overflow = "";
    },
  };
}

/**
 * The close: every part but the bar goes at once, the cross turns back
 * into the lines, then the dots shrink back to the rim of Close; the bar
 * stays on top to the end. Radix keeps the menu mounted through its CSS
 * hold, MENU_CLOSE_HOLD_MS, which this fills; then the page's own bar,
 * hidden under the menu's until then, is in the same place.
 */
export function closeSweep(
  content: HTMLElement,
  overlay: HTMLElement | null,
): SweepHandle {
  const canvas = content.querySelector<HTMLCanvasElement>(
    'canvas[data-part="menu-sweep"]',
  );
  const { width, height, origin, rim, reach } = geometry(content);
  const paint = canvas === null ? null : painter(canvas, origin, width, height);
  const { parts, topRule } = partsOf(content);
  const run = tracker(content);

  const going = [...parts, ...(topRule ? [topRule] : [])];
  for (const element of going) {
    run.play(element, [{ opacity: 1 }, { opacity: 0 }], {
      duration: PART.fadeOutMs,
      easing: STANDARD,
      fill: "forwards",
    });
  }
  const icon = iconOf(content);
  if (icon !== null) {
    run.over(ICON_MORPH_MS, EASE_OUT_EXPO, (e) =>
      icon.setAttribute("d", iconPath(1 - e)),
    );
  }

  if (canvas !== null && paint !== null) {
    run.after(SWEEP_CLOSE_LEAD_MS, () => {
      setSweep([content, overlay], "close");
      canvas.hidden = false;
      paint(closeFront(0, reach, rim));
      run.over(SWEEP_CLOSE_MS, SWEEP_CLOSE_EASE, (e) =>
        paint(closeFront(e, reach, rim)),
      );
    });
  }

  return {
    cancel() {
      run.stop();
      setSweep([content, overlay], null);
      if (canvas !== null) canvas.hidden = true;
      icon?.setAttribute("d", iconPath(1));
    },
  };
}
