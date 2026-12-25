import { useEffect, useState } from "react";

/** How far down the screen a part's heading must pass to count as read. */
export const READING_LINE = 0.3;

/**
 * The part being read: the last whose top has passed READING_LINE of the
 * screen's height, the last part once the page can scroll no further, and
 * none above the first. Plain numbers, so it is tested without a layout.
 */
export function partInView(
  tops: readonly { id: string; top: number }[],
  screenHeight: number,
  atEnd: boolean,
): string | null {
  if (tops.length === 0) return null;
  if (atEnd) return tops[tops.length - 1]?.id ?? null;
  const line = screenHeight * READING_LINE;
  let current: string | null = null;
  for (const { id, top } of tops) {
    if (top <= line) current = id;
  }
  return current;
}

/**
 * The part being read, for a page's list of its parts: null in the static
 * HTML, then measured once a frame at most, on scroll and resize. Measured,
 * not watched for crossings: a jump (the End key, the rail) can pass every
 * part without one of them crossing anything. Above the first part it is
 * above, null unless the list names one.
 */
export function usePartInView(
  parts: readonly { id: string }[],
  above: string | null = null,
): string | null {
  const [current, setCurrent] = useState<string | null>(null);

  useEffect(() => {
    let frame: number | null = null;
    const measure = () => {
      frame = null;
      const root = document.documentElement;
      const tops = parts.flatMap(({ id }) => {
        const element = document.getElementById(id);
        return element === null
          ? []
          : [{ id, top: element.getBoundingClientRect().top }];
      });
      const atEnd =
        window.scrollY > 0 &&
        window.scrollY + window.innerHeight >= root.scrollHeight - 2;
      setCurrent(partInView(tops, window.innerHeight, atEnd) ?? above);
    };
    const queue = () => {
      if (frame === null) frame = window.requestAnimationFrame(measure);
    };

    measure();
    window.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", queue);
    return () => {
      if (frame !== null) window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", queue);
      window.removeEventListener("resize", queue);
    };
  }, [parts, above]);

  return current;
}
