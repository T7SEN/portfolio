"use client";

import { useEffect, useState } from "react";

import { cx } from "@/components/site/class-names";

type Part = { id: string; label: string };

type PrivacyContentsProps = {
  /** The list's accessible name. */
  name: string;
  parts: readonly Part[];
};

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
 * The privacy page's contents (D-201): a link to each part, chips below
 * 1024 px and a plain list beside the parts from it. The part being read is
 * marked, aria-current="location" and in glow, and the mark follows the
 * scroll [T7SEN, 19 Nov 2026]; none is marked in the static HTML or above
 * the first part. Measured once a frame at most, on scroll and resize. The
 * list rises into view as one block when it starts below the first screen
 * (REQ-MOT-05).
 */
export function PrivacyContents({ name, parts }: PrivacyContentsProps) {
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
      setCurrent(partInView(tops, window.innerHeight, atEnd));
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
  }, [parts]);

  return (
    <nav
      aria-label={name}
      data-reveal=""
      className="lg:sticky lg:top-12 lg:self-start"
    >
      <ul className="flex flex-wrap gap-2 lg:flex-col lg:flex-nowrap lg:gap-1 lg:border-s lg:border-raised lg:ps-4">
        {parts.map((part) => (
          <li key={part.id}>
            <a
              href={`#${part.id}`}
              aria-current={current === part.id ? "location" : undefined}
              className={cx(
                // A chip on a phone and a tablet, a plain line beside the
                // parts from 1024 px; the part being read in glow.
                "inline-flex min-h-11 items-center rounded-full border border-edge/40 px-4 text-sm text-muted transition-colors hover:text-paper focus-visible:text-paper lg:rounded-none lg:border-0 lg:px-0",
                "aria-[current=location]:border-glow/60 aria-[current=location]:text-text lg:aria-[current=location]:text-glow",
                // A contrast theme takes the colours away.
                "forced-colors:aria-[current=location]:underline forced-colors:aria-[current=location]:decoration-2 forced-colors:aria-[current=location]:underline-offset-4",
              )}
            >
              {part.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
